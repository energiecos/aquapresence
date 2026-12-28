// Season closing and archive files (SPEC §10). Files live under DATA_DIR/archives/<season>/.
import { addDays, seasonOf, uuidv7 } from "@aquapresence/shared";
import { and, asc, eq, gt } from "drizzle-orm";
import { existsSync, renameSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Db } from "../db/index.js";
import { DEFAULT_DATABASE_PATH } from "../db/index.js";
import { groups, seasons, sessions } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { buildTables, fileSafe, renderCsv, renderXlsx } from "./exports.js";
import { applyIntake } from "./intake.js";

/** Read at call time (tests point it at a temp dir). Default: next to the database file. */
export const dataDir = () =>
  resolve(process.env.DATA_DIR ?? dirname(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH));
export const archivesDir = () => join(dataDir(), "archives");

// The generated names must match the validated archive download routes.
const archiveName = (s: string) => fileSafe(s).replace(/[^\p{L}\p{N}._-]+/gu, "_");

/** Writes the club xlsx and one detail csv per group that had sessions. Returns the file names. */
async function writeArchives(db: Db, season: typeof seasons.$inferSelect, dir: string) {
  const range = { from: season.startDate, to: season.endDate };
  const label = archiveName(season.label);
  const files: string[] = [];
  const write = async (name: string, body: Buffer) => {
    await writeFile(join(dir, name), body);
    files.push(name);
  };

  const club = buildTables(db, range);
  await write(
    `presences_club_${label}.xlsx`,
    await renderXlsx([club.summary, club.bySwimmer, club.byCoach, club.matrix, club.detail]),
  );

  const seasonGroups = db
    .selectDistinct({ id: groups.id, name: groups.name })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(eq(sessions.seasonId, season.id))
    .orderBy(groups.name)
    .all();
  const used = new Set<string>();
  for (const g of seasonGroups) {
    let name = `presences_${archiveName(g.name)}_${label}.csv`;
    for (let n = 2; used.has(name); n++)
      name = `presences_${archiveName(g.name)}-${n}_${label}.csv`; // same group name twice
    used.add(name);
    await write(name, renderCsv(buildTables(db, { ...range, groupIds: [g.id] }, false).detail));
  }
  return files;
}

/** The first season starting after `endDate`, or a new one-year season right after it. */
function nextSeasonDates(endDate: string) {
  const from = addDays(endDate, 1);
  const [y, m, d] = from.split("-").map(Number);
  const to = addDays(new Date(Date.UTC(y! + 1, m! - 1, d!)).toISOString().slice(0, 10), -1);
  return { from, to, label: seasonOf(from).label };
}

/**
 * Archives first (a failed write closes nothing), then one transaction: season closed, next season
 * created if absent and made active (otherwise the club has no active season and no session is generated).
 */
export async function closeSeason(db: Db, admin: AuthUser, id: string) {
  const season = db.select().from(seasons).where(eq(seasons.id, id)).get();
  if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
  if (season.status === "closed") throw new AppError("SEASON_CLOSED");
  if (season.status !== "active") {
    throw new AppError("CONFLICT", "Seule la saison active peut être clôturée.");
  }

  const root = archivesDir();
  await mkdir(root, { recursive: true });
  const base = archiveName(season.label);
  const folder = existsSync(join(root, base)) ? base + "-" + uuidv7() : base;
  const temp = await mkdtemp(join(root, ".pending-"));
  try {
    // A concurrent edit during Excel generation would produce an obsolete archive.
    const changes = db.$client.prepare("SELECT total_changes()").pluck();
    const before = changes.get();
    const files = await writeArchives(db, season, temp);
    return db.transaction((tx) => {
      if (changes.get() !== before)
        throw new AppError(
          "CONFLICT",
          "Des données ont changé pendant la clôture. Réessaie après la synchronisation des appareils.",
        );
      applyIntake(tx, admin, id);
      const now = new Date().toISOString();
      // `status = 'active'` in the WHERE: a concurrent close loses here instead of closing twice.
      const closed = tx
        .update(seasons)
        .set({ status: "closed", closedAt: now })
        .where(and(eq(seasons.id, id), eq(seasons.status, "active")))
        .returning()
        .get();
      if (!closed) throw new AppError("SEASON_CLOSED");
      audit(tx, admin.id, "season.close", "season", id, { folder, files });

      let next = tx
        .select()
        .from(seasons)
        .where(and(gt(seasons.startDate, season.endDate), eq(seasons.status, "planned")))
        .orderBy(asc(seasons.startDate))
        .get();
      let created = false;
      if (!next) {
        const n = nextSeasonDates(season.endDate);
        next = tx
          .insert(seasons)
          .values({
            id: uuidv7(),
            label: n.label,
            startDate: n.from,
            endDate: n.to,
            status: "active",
          })
          .returning()
          .get();
        created = true;
        audit(tx, admin.id, "season.create", "season", next.id, {
          label: n.label,
          reason: "season.close",
        });
      } else if (next.status === "planned") {
        next = tx
          .update(seasons)
          .set({ status: "active" })
          .where(eq(seasons.id, next.id))
          .returning()
          .get()!;
        audit(tx, admin.id, "season.activate", "season", next.id, { reason: "season.close" });
      }
      renameSync(temp, join(root, folder));
      return {
        season: closed,
        nextSeason: next,
        nextSeasonCreated: created,
        archive: { folder, files },
      };
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function listArchives(strict = false) {
  const root = archivesDir();
  const folders = await readdir(root, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
    if (strict && e.code !== "ENOENT") throw e;
    return [];
  });
  const archives = [];
  for (const f of folders.filter((e) => e.isDirectory() && !e.name.startsWith("."))) {
    const files = [];
    for (const e of await readdir(join(root, f.name), { withFileTypes: true })) {
      if (!e.isFile()) continue;
      const s = await stat(join(root, f.name, e.name));
      files.push({ name: e.name, size: s.size, modifiedAt: s.mtime.toISOString() });
    }
    archives.push({ season: f.name, files: files.sort((a, b) => a.name.localeCompare(b.name)) });
  }
  return archives.sort((a, b) => b.season.localeCompare(a.season));
}

/** No dot first (so never "." / ".."), no separator: a plain file or folder name. */
const SAFE_NAME = /^[\p{L}\p{N}_-][\p{L}\p{N}._-]{0,199}$/u;

/**
 * Absolute path of an archive file, or an error. Two independent checks against path traversal:
 * the names are validated, then the resolved path must still lie inside the archives folder.
 */
export async function resolveArchive(season: string, file: string): Promise<string> {
  if (!SAFE_NAME.test(season) || !SAFE_NAME.test(file)) {
    throw new AppError("VALIDATION_ERROR", "Nom de fichier invalide.");
  }
  const root = archivesDir();
  const path = resolve(root, season, file);
  const rel = relative(root, path);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new AppError("VALIDATION_ERROR", "Nom de fichier invalide.");
  }
  const parent = await lstat(join(root, season)).catch(() => null);
  if (!parent?.isDirectory()) throw new AppError("NOT_FOUND", "Archive introuvable.");
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile()) throw new AppError("NOT_FOUND", "Archive introuvable.");
  return path;
}
