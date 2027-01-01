import { readDirectory } from "./venues.js";
import { InvalidBackupSection, validateRestoredData } from "./restoreValidation.js";
import { trashSnapshot } from "./trash.js";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
} from "node:crypto";

import { gzipSync, gunzipSync } from "node:zlib";
import {
  existsSync,
  lstatSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { delegationSchema, clubSchema, passwordSchema, uuidv7 } from "@aquapresence/shared";
import { openDb, migrateDb, type Db } from "../db/index.js";
import { users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { clearSessionCookie, COOKIE } from "../plugins/auth.js";
import { assertCurrentSession, findSession, verifyPassword } from "./auth.js";
import { dataDir, archivesDir, listArchives, resolveArchive } from "./archive.js";
import { audit } from "./audit.js";
import { withBackupLock } from "./backupLock.js";
import { snapshot } from "./backup.js";
import { createRecovery, restoreRecovery } from "./recovery.js";

// The PC format carries records only, never SQL, SQLite files or executable code.
const LEGACY = Buffer.from("AQUAPRESENCE-PC1\n");
const MAGIC = Buffer.from("AQUAPRESENCE-PC2:scrypt:131072:8:1\n");
const MAX = 64 * 1024 * 1024;
function derive(pass: string, salt: Buffer, legacy = false) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      pass,
      salt,
      32,
      { N: legacy ? 16384 : 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
const name = z
  .string()
  .regex(/^[\p{L}\p{N}_-][\p{L}\p{N}._-]{0,199}$/u)
  .refine((v) => !v.endsWith(".") && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(v));
const payload = z.object({
  createdAt: z.iso.datetime(),
  schema: z.string(),
  tables: z.record(z.string(), z.array(z.array(z.union([z.number(), z.string(), z.null()])))),
  archives: z.array(
    z.object({ dir: name, file: name.refine((v) => /\.(xlsx|csv)$/.test(v)), bytes: z.base64() }),
  ),
});
type Copy = z.infer<typeof payload>;
function structure(db: Db) {
  const tables = db.$client
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('auth_sessions','calendar_feeds','device_locks','device_push','known_devices','login_throttle','sync_contacts','maintenance_log','admin_mfa','__drizzle_migrations') ORDER BY name",
    )
    .pluck()
    .all() as string[];
  // Source identifiers only from local migrations. Column order can differ between deployments.
  return tables.map((table) => ({
    table,
    columns: db.$client
      .prepare("SELECT name FROM pragma_table_info(?) ORDER BY name")
      .pluck()
      .all(table) as string[],
  }));
}
const fingerprint = (db: Db) =>
  createHash("sha256")
    .update(JSON.stringify(structure(db)))
    .digest("hex");
function records(db: Db) {
  const tables: Copy["tables"] = {};
  for (const { table, columns } of structure(db)) {
    tables[table] = db.$client
      .prepare("SELECT " + columns.map((c) => '"' + c + '"').join(",") + ' FROM "' + table + '"')
      .raw()
      .all() as Copy["tables"][string];
  }
  const cols = structure(db).find((t) => t.table === "users")?.columns;
  if (!cols || !cols.includes("password_hash")) throw invalid();
  for (const user of tables.users) user[cols.indexOf("password_hash")] = "disabled";
  return tables;
}
async function encode(db: Db, passphrase: string) {
  const start = changes(db);
  const archives: Copy["archives"] = [];
  let size = 0;
  for (const season of await listArchives(true))
    for (const f of season.files) {
      if (!/\.(xlsx|csv)$/.test(f.name)) continue;
      if (!name.safeParse(f.name).success || !name.safeParse(season.season).success)
        throw invalid();
      size += f.size;
      if (size > MAX) throw tooBig();
      const file = await resolveArchive(season.season, f.name);
      archives.push({
        dir: season.season,
        file: f.name,
        bytes: readFileSync(file).toString("base64"),
      });
    }
  if (start !== changes(db)) throw changed();
  const raw = Buffer.from(
    JSON.stringify({
      createdAt: new Date().toISOString(),
      tables: records(db),
      schema: fingerprint(db),
      archives,
    }),
  );
  if (raw.length > MAX) throw tooBig();
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const key = (await derive(passphrase, salt)) as Buffer;
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    MAGIC,
    salt,
    iv,
    cipher.update(gzipSync(raw)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  if (encrypted.length > MAX) throw tooBig();
  return encrypted;
}
const changes = (db: Db) => db.$client.prepare("SELECT total_changes()").pluck().get();
const tooBig = () =>
  new AppError("VALIDATION_ERROR", "La copie dépasse 64 Mio. Utilise la sauvegarde serveur.");
const changed = () =>
  new AppError(
    "CONFLICT",
    "Des données ont changé. Synchronise les appareils et réessaie sans nouvelle saisie.",
  );
const invalid = () =>
  new AppError(
    "VALIDATION_ERROR",
    "Fichier incompatible, endommagé ou phrase de sauvegarde incorrecte.",
  );
async function decode(db: Db, bytes: Buffer, passphrase: string) {
  const legacy = bytes.subarray(0, LEGACY.length).equals(LEGACY);
  const n = legacy ? LEGACY.length : MAGIC.length;
  if (
    (!legacy && !bytes.subarray(0, n).equals(MAGIC)) ||
    bytes.length < n + 44 ||
    bytes.length > MAX
  )
    throw invalid();
  try {
    const key = (await derive(passphrase, bytes.subarray(n, n + 16), legacy)) as Buffer;
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(n + 16, n + 28));
    decipher.setAuthTag(bytes.subarray(-16));
    const compressed = Buffer.concat([
      decipher.update(bytes.subarray(n + 28, -16)),
      decipher.final(),
    ]);
    const copy = payload.parse(
      JSON.parse(gunzipSync(compressed, { maxOutputLength: MAX }).toString("utf8")),
    );
    // Recognize only exact legacy table layouts. A legacy copy grants no new privileges.
    const layout37 = ["trials", "training_files"];
    const layout34 = [...layout37, "lane_plan"];
    const layout30 = [...layout34, "member_files"];
    const layout29 = [...layout30, "trainings"];
    const layout15 = [...layout29, "report_jobs", "report_budgets", "report_settings"];
    const layout14 = [...layout15, "watch_contacts", "watch_settings"];
    const timesheets = [...layout14, "timesheets"];
    const camps = [...timesheets, "camps"];
    const hours = [...camps, "coach_hours"];
    const supervision = [...hours, "supervision_policy"];
    const venues = [...supervision, "venue_directory"];
    const intake = [...venues, "season_intakes"];
    const places = [...intake, "admissions", "capacity_rules"];
    const bin = [...places, "trash", "trash_policy"];
    const plans = [
      ...bin,
      "enrollments",
      "plan_members",
      "plan_revisions",
      "plan_publications",
      "plan_scenarios",
    ];
    const current = structure(db);
    // Columns added to an existing table, by the first version that has them.
    const without = (table: string, column: string) => (t: (typeof current)[number]) =>
      t.table === table ? { ...t, columns: t.columns.filter((c) => c !== column) } : t;
    const before42 = current.map(without("swimmers", "away"));
    const before39 = before42.map(without("sessions", "training_files"));
    const before37 = before39.map(without("enrollments", "days"));
    const before32 = before37.map(without("swimmers", "emergency"));
    const before30 = before32.map(without("sessions", "training"));
    const fill = (table: string, column: string) => {
      const at = current.find((t) => t.table === table)!.columns.indexOf(column);
      for (const row of copy.tables[table]!) row.splice(at, 0, null);
    };
    for (const [i, missing] of [
      [], // 2.39 to 2.41
      [], // 2.38
      layout37, // 2.37
      layout37, // 2.35 and 2.36
      layout34, // 2.32 to 2.34
      layout34, // 2.31
      layout30,
      layout29,
      layout15,
      layout14,
      timesheets,
      camps,
      hours,
      supervision,
      venues,
      intake,
      places,
      bin,
      [...bin, "enrollments"],
      plans,
      [...plans, "coach_absences", "substitutions"],
      [...plans, "coach_absences", "substitutions", "user_delegations"],
      [...plans, "coach_absences", "substitutions", "user_delegations", "message_reads"],
    ].entries()) {
      const old = missing.includes("trainings");
      const columns =
        i < 1 ? before42 : i < 3 ? before39 : i < 5 ? before37 : old ? before30 : before32;
      if (
        missing.every((t) => !Object.hasOwn(copy.tables, t)) &&
        copy.schema ===
          createHash("sha256")
            .update(JSON.stringify(columns.filter((t) => !missing.includes(t.table))))
            .digest("hex")
      ) {
        for (const table of missing) copy.tables[table] = [];
        if (i > 2) fill("enrollments", "days");
        fill("swimmers", "away"); // columns are sorted by name: the first one goes first
        if (i > 4) fill("swimmers", "emergency");
        if (old) fill("sessions", "training");
        if (i > 0) fill("sessions", "training_files");
        copy.schema = fingerprint(db);
        break;
      }
    }
    if (copy.schema !== fingerprint(db)) throw invalid();
    return copy;
  } catch {
    throw invalid();
  }
}

// Preserve the local audit trail. Keep disabled references for actors who did not yet exist in the copy.
function loadRecords(db: Db, copy: Copy, actorId?: string) {
  const sql = db.$client;
  sql.exec("PRAGMA defer_foreign_keys=ON");
  const defs = structure(db);
  if (Object.keys(copy.tables).length !== defs.length) throw invalid();
  // A web restore replaces business data, never the live access control or audit history.
  // known_devices stays too: a pending remote erase must survive the restore.
  const protectedTables = new Set(["users", "user_delegations", "audit_log"]);
  sql.exec(
    "DELETE FROM auth_sessions; DELETE FROM calendar_feeds; DELETE FROM device_push; DELETE FROM device_locks; DELETE FROM sync_contacts",
  );
  for (const { table } of defs)
    if (!actorId || !protectedTables.has(table)) sql.exec('DELETE FROM "' + table + '"');
  for (const { table, columns } of defs) {
    if (actorId && protectedTables.has(table)) {
      if (table === "users") {
        const stub = sql.prepare(
          "INSERT INTO users (id,username,display_name,password_hash,role,active,created_at,updated_at) VALUES (?,?,?,'disabled','coach',0,?,?) ON CONFLICT(id) DO NOTHING",
        );
        const now = new Date().toISOString();
        for (const row of copy.tables.users) {
          const id = z.string().min(1).max(128).parse(row[columns.indexOf("id")]);
          const name = z.string().max(200).parse(row[columns.indexOf("display_name")]);
          stub.run(id, "archive-" + uuidv7(), name, now, now);
        }
      }
      continue;
    }
    // A report binary from a third-party copy is never served to the next administrator.
    if (actorId && table === "report_jobs") continue;
    const statement = sql.prepare(
      'INSERT INTO "' +
        table +
        '" (' +
        columns.map((c) => '"' + c + '"').join(",") +
        ") VALUES (" +
        columns.map(() => "?").join(",") +
        ")" +
        (table === "audit_log" ? " ON CONFLICT(id) DO NOTHING" : ""),
    );
    if (!Array.isArray(copy.tables[table])) throw invalid();
    for (const row of copy.tables[table]) {
      if (row.length !== columns.length) throw invalid();
      statement.run(...row);
    }
  }
  if (
    sql.prepare("PRAGMA foreign_key_check").get() ||
    !sql.prepare("SELECT id FROM users WHERE role='admin' AND active=1").get()
  )
    throw invalid();
  validateRestoredData(db);
  readDirectory(db);
  for (const copy of sql.prepare("SELECT contents FROM trash").pluck().iterate())
    trashSnapshot.parse(JSON.parse(String(copy)));
  for (const identity of sql.prepare("SELECT identity FROM club").pluck().all())
    clubSchema.parse(JSON.parse(String(identity)));
  for (const grant of sql.prepare("SELECT grants FROM user_delegations").pluck().all())
    delegationSchema.strict().parse(JSON.parse(String(grant)));
  for (const team of sql.prepare("SELECT coach_ids FROM groups").pluck().all())
    z.array(z.string()).parse(JSON.parse(String(team)));
}
function inspect(copy: Copy) {
  const temp = openDb(":memory:");
  try {
    migrateDb(temp);
    temp.$client.transaction(() => loadRecords(temp, copy))();
    return {
      createdAt: copy.createdAt,
      groups: copy.tables.groups.length,
      swimmers: copy.tables.swimmers.length,
      sessions: copy.tables.sessions.length,
      archives: copy.archives.length,
    };
  } catch (error) {
    if (error instanceof InvalidBackupSection) throw error;
    throw invalid();
  } finally {
    temp.$client.close();
  }
}

async function restore(db: Db, copy: Copy, req: FastifyRequest) {
  const actor = req.user!;
  const root = dataDir();
  const dir = join(root, "backups");
  mkdirSync(dir, { recursive: true });
  const checkpoint = join(dir, "complet_avant_restauration_" + randomUUID());
  const temp = mkdtempSync(join(root, ".pc-"));
  const stage = join(temp, "archives"),
    old = join(temp, "previous");
  const target = archivesDir();
  let committed = false;
  let swapped = false;
  let moved = false;
  try {
    mkdirSync(stage);
    for (const a of copy.archives) {
      mkdirSync(join(stage, a.dir), { recursive: true });
      writeFileSync(join(stage, a.dir, a.file), Buffer.from(a.bytes, "base64"), {
        flag: "wx",
        mode: 0o600,
      });
    }
    const before = changes(db);
    const file = join(temp, "before.db");
    snapshot(db, file);
    await createRecovery(file, target, checkpoint);
    assertCurrentSession(db, req.cookies[COOKIE]!, actor);
    if (before !== changes(db)) throw changed();
    // No await while the transaction and the directory swap are in progress.
    db.$client.transaction(() => {
      loadRecords(db, copy, actor.id);
      audit(db, actor.id, "backup.restore", "backup", actor.id, { createdAt: copy.createdAt });
      if (existsSync(target)) {
        renameSync(target, old);
        moved = true;
      }
      renameSync(stage, target);
      swapped = true;
    })();
    committed = true;
  } catch (error) {
    if (swapped) renameSync(target, stage);
    if (moved) renameSync(old, target);
    throw error;
  } finally {
    // Never discard the original directory if a filesystem rollback itself failed.
    if (committed || !existsSync(old)) rmSync(temp, { recursive: true, force: true });
  }
}

// Only complete local sets produced by this installation are eligible. No path from a request.
const localName =
  /^complet_(?:\d{4}-\d\d-\d\d(?:_\d\d-\d\d)?|manuel_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z|avant_restauration_[a-f0-9-]{36})$/;
function localCopies() {
  const root = join(dataDir(), "backups");
  if (!existsSync(root) || !lstatSync(root).isDirectory()) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && localName.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
}

/** Same major version, never from a later minor: its migrations are unknown here. */
export function restorableVersion(version: string, current: string) {
  const [from, to] = [version, current].map((v) => /^(\d+)\.(\d+)\.\d+$/.exec(v));
  return !!from && !!to && from[1] === to[1] && Number(from[2]) <= Number(to[2]);
}

async function fromLocal(db: Db, folder: string) {
  if (!localCopies().includes(folder)) throw invalid();
  const source = join(dataDir(), "backups", folder);
  const temp = mkdtempSync(join(dataDir(), ".verify-"));
  const dest = join(temp, "data");
  try {
    const { version, createdAt } = await restoreRecovery(source, dest);
    const { version: current } = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    );
    if (!restorableVersion(version, current)) throw invalid();
    z.iso.datetime().parse(createdAt);
    const archiveRoot = join(dest, "archives");
    const archives: Copy["archives"] = [];
    let total = lstatSync(join(dest, "aquapresence.db")).size;
    if (total > MAX) throw tooBig();
    for (const dir of readdirSync(archiveRoot)) {
      name.parse(dir);
      for (const file of readdirSync(join(archiveRoot, dir))) {
        if (!/\.(xlsx|csv)$/.test(file)) continue;
        name.parse(file);
        total += lstatSync(join(archiveRoot, dir, file)).size;
        if (total > MAX) throw tooBig();
        archives.push({
          dir,
          file,
          bytes: readFileSync(join(archiveRoot, dir, file)).toString("base64"),
        });
      }
    }
    const tempDb = openDb(join(dest, "aquapresence.db"));
    try {
      migrateDb(tempDb);
      if (fingerprint(tempDb) !== fingerprint(db)) throw invalid();
      return { createdAt, archives, tables: records(tempDb), schema: fingerprint(tempDb) };
    } finally {
      tempDb.$client.close();
    }
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(
      "VALIDATION_ERROR",
      "La sauvegarde serveur est incomplète ou incompatible. Vérifie le dossier et la version.",
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
const credentials = z.object({ password: z.string().min(1).max(200), passphrase: passwordSchema });
async function authorize(db: Db, req: FastifyRequest, password: string) {
  const row = db.select().from(users).where(eq(users.id, req.user!.id)).get();
  if (!row || !(await verifyPassword(row.passwordHash, password)))
    throw new AppError("INVALID_CREDENTIALS", "Mot de passe administrateur incorrect.");
  assertCurrentSession(db, req.cookies[COOKIE]!, req.user!);
}
export function registerPortableBackup(app: FastifyInstance, db: Db) {
  const previews = new Map<string, { hash: string; expires: number; token: string }>();
  const limit = app.rateLimit({
    max: 8,
    timeWindow: "1 minute",
    keyGenerator: (req) => req.user!.id,
  });
  app.get("/backup-local", async () => ({ folders: localCopies() }));
  app.post("/restore-local", { preHandler: limit }, async (req, reply) => {
    const folder = z.string().regex(localName);
    const input = z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("preview"), folder }),
        z.object({
          action: z.literal("restore"),
          folder,
          password: credentials.shape.password,
          token: z.uuid(),
          confirm: z.literal("RESTAURER"),
        }),
      ])
      .parse(req.body);
    const owner = createHash("sha256").update(req.cookies[COOKIE]!).digest("hex");
    return withBackupLock(db, async () => {
      for (const [key, p] of previews) if (p.expires < Date.now()) previews.delete(key);
      if (input.action === "restore") await authorize(db, req, input.password);
      const copy = await fromLocal(db, input.folder);
      const hash = createHash("sha256")
        .update(input.folder)
        .update(JSON.stringify(copy))
        .digest("hex");
      if (input.action === "preview") {
        const token = randomUUID();
        const data = inspect(copy);
        previews.set(owner, { hash, expires: Date.now() + 300000, token });
        return { ...data, token };
      }
      const p = previews.get(owner);
      if (!p || p.hash !== hash || p.token !== input.token)
        throw new AppError("CONFLICT", "Vérifie à nouveau la copie serveur.");
      previews.delete(owner);
      await restore(db, copy, req);
      clearSessionCookie(reply);
      return { restored: true };
    });
  });
  app.post("/backup-pc", { preHandler: limit }, async (req, reply) => {
    const { password, passphrase } = credentials.parse(req.body);
    if (password === passphrase)
      throw new AppError(
        "VALIDATION_ERROR",
        "Utilise une phrase de sauvegarde différente du mot de passe du compte.",
      );
    return withBackupLock(db, async () => {
      await authorize(db, req, password);
      const body = await encode(db, passphrase);
      assertCurrentSession(db, req.cookies[COOKIE]!, req.user!);
      audit(db, req.user!.id, "backup.download", "backup", req.user!.id);
      return reply
        .type("application/octet-stream")
        .header(
          "Content-Disposition",
          'attachment; filename="AquaPresence-' +
            new Date().toISOString().replaceAll(":", "-") +
            '.aqua"',
        )
        .send(body);
    });
  });
  app.addContentTypeParser(
    "application/x-aquapresence",
    { parseAs: "buffer" },
    (_req, body, done) => done(null, body),
  );
  app.post(
    "/restore-pc",
    {
      bodyLimit: MAX + 8192,
      onRequest: async (req) => {
        if (req.headers["content-type"]?.split(";")[0] !== "application/x-aquapresence")
          throw invalid();
        const token = req.cookies[COOKIE];
        const user = token && findSession(db, token)?.user;
        if (!user) throw new AppError("UNAUTHENTICATED");
        if (user.role !== "admin" || user.mustChangePassword) throw new AppError("FORBIDDEN");
      },
      preHandler: limit,
    },
    async (req, reply) => {
      if (!Buffer.isBuffer(req.body)) throw invalid();
      const n = req.body.indexOf(10);
      if (n < 1 || n > 8192) throw invalid();
      let meta: unknown;
      try {
        meta = JSON.parse(req.body.toString("utf8", 0, n));
      } catch {
        throw invalid();
      }
      const input = z
        .discriminatedUnion("action", [
          z.object({ action: z.literal("preview"), passphrase: passwordSchema }),
          credentials.extend({
            action: z.literal("restore"),
            token: z.uuid(),
            confirm: z.literal("RESTAURER"),
          }),
        ])
        .parse(meta);
      const file = req.body.subarray(n + 1);
      const hash = createHash("sha256").update(file).digest("hex");
      const owner = createHash("sha256").update(req.cookies[COOKIE]!).digest("hex");
      return withBackupLock(db, async () => {
        for (const [key, p] of previews) if (p.expires < Date.now()) previews.delete(key);
        if (input.action === "preview") {
          const data = inspect(await decode(db, file, input.passphrase));
          const token = randomUUID();
          previews.set(owner, { hash, expires: Date.now() + 300000, token });
          return { ...data, token };
        }
        const p = previews.get(owner);
        if (!p || p.hash !== hash || p.token !== input.token)
          throw new AppError("CONFLICT", "Vérifie à nouveau le fichier avant de restaurer.");
        await authorize(db, req, input.password);
        const copy = await decode(db, file, input.passphrase);
        previews.delete(owner);
        await restore(db, copy, req);
        clearSessionCookie(reply);
        return { restored: true };
      });
    },
  );
}
