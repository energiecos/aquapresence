// Publish automatic and manual recovery sets on the host's approved storage targets.
import { addDays, toParisDate, toParisTime } from "@aquapresence/shared";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { lstat, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Db } from "../db/index.js";
import { AppError } from "../errors.js";
import { dataDir } from "./archive.js";
import { backupKey } from "./backupCrypto.js";
import { withBackupLock } from "./backupLock.js";
import {
  assertDestination,
  backupDestinations,
  dueSlot,
  identity,
  readPolicy,
  readResults,
  writeResults,
} from "./backupPolicy.js";
import { purgeKnownDevices } from "./knownDevices.js";
import { purgeMemberFiles } from "./memberFiles.js";
import { sealMfa } from "./mfa.js";
import { assertFreeSpace, createRecovery, recoverySize, verifyRecovery } from "./recovery.js";
import { purgeEmergencyContacts } from "./swimmers.js";
import { purgeProcessedMutations } from "./sync.js";
import { purgeSyncContacts } from "./syncContacts.js";
import { purgeExpiredTrash } from "./trash.js";

const BACKUP_KEEP_DAYS = 14;
const BACKUP_FROM_HOUR = 3; // Paris time: after this hour the day's snapshot is due

/** Only publish a complete snapshot. A restore must not revive old login cookies. */
export function snapshot(db: Db, file: string) {
  const temp = file + "." + randomUUID() + ".partial";
  try {
    db.$client.prepare("VACUUM INTO ?").run(temp);
    const copy = new Database(temp, { fileMustExist: true });
    try {
      copy.pragma("journal_mode = DELETE");
      copy.pragma("secure_delete = ON");
      const legacy = copy
        .prepare("SELECT user_id,secret FROM admin_mfa WHERE secret NOT LIKE 'v1:%'")
        .all() as { user_id: string; secret: string }[];
      for (const row of legacy)
        copy
          .prepare("UPDATE admin_mfa SET secret=? WHERE user_id=?")
          .run(sealMfa(row.user_id, Buffer.from(row.secret, "base64")), row.user_id);
      copy.exec(
        "DELETE FROM auth_sessions; DELETE FROM calendar_feeds; DELETE FROM device_push; DELETE FROM device_locks; DELETE FROM known_devices; DELETE FROM sync_contacts; DELETE FROM login_throttle",
      );
      if (
        copy.pragma("quick_check", { simple: true }) !== "ok" ||
        copy.prepare("PRAGMA foreign_key_check").get()
      ) {
        throw new Error("Échec du contrôle d’intégrité de la sauvegarde.");
      }
    } finally {
      copy.close();
    }
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Legacy SQLite-only format, derived from the verified set when a schedule runs. */
export function runBackup(
  db: Db,
  now = new Date(),
  dir = join(dataDir(), "backups"),
  scheduled?: { name: string; folder: string; keepDays: number },
): string | null {
  const iso = now.toISOString();
  const today = toParisDate(iso);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `aquapresence_${scheduled?.name ?? today}.db`);
  let created: string | null = null;
  if (scheduled) {
    const partial = file + "." + randomUUID() + ".partial";
    try {
      copyFileSync(join(scheduled.folder, "data", "aquapresence.db"), partial);
      renameSync(partial, file);
      created = file;
    } finally {
      rmSync(partial, { force: true });
    }
  } else if (
    Number(toParisTime(iso).slice(0, 2)) >= BACKUP_FROM_HOUR &&
    !readdirSync(dir).includes(`aquapresence_${today}.db`)
  ) {
    snapshot(db, file);
    created = file;
  }

  const oldest = addDays(today, -(scheduled?.keepDays ?? BACKUP_KEEP_DAYS));
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const day = standalone.exec(entry.name)?.[1];
    if (entry.isFile() && day && day < oldest) rmSync(join(dir, entry.name));
  }
  return created;
}

const automatic = /^complet_(\d{4}-\d{2}-\d{2})(?:_\d{2}-\d{2})?$/;
const standalone = /^aquapresence_(\d{4}-\d{2}-\d{2})(?:_\d{2}-\d{2})?\.db$/;

// Run only after a new successful automatic copy on this particular target.
export async function rotate(dir: string, oldest: string, now: Date) {
  // Manual copies have separate retention. Never infer consent from the automatic schedule.
  const days = Number(process.env.MANUAL_KEEP_DAYS);
  const rotateManual = Number.isInteger(days) && days >= 30 && days <= 3650;
  const cutoff = now.getTime() - days * 86400000;
  let failed = false;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    const day = automatic.exec(entry.name)?.[1];
    const manual =
      rotateManual &&
      /^(?:complet_)?manuel_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z(?:\.db)?$|^complet_avant_restauration_[a-f0-9-]{36}$/.test(
        entry.name,
      ) &&
      !entry.isSymbolicLink() &&
      (await lstat(file)).mtimeMs < cutoff;
    if (
      manual &&
      entry.isFile() &&
      entry.name.startsWith("manuel_") &&
      entry.name.endsWith(".db")
    ) {
      await rm(file);
      continue;
    }
    if (
      entry.isDirectory() &&
      ((day && day < oldest) || (manual && entry.name.startsWith("complet_")))
    ) {
      try {
        await verifyRecovery(file);
        await rm(file, { recursive: true });
      } catch (error) {
        failed = true;
        console.error("Nettoyage impossible", error);
      }
    }
  }
  if (failed) throw Error("Nettoyage incomplet.");
}

export function runNightly(db: Db, now = new Date(), root = dataDir()) {
  return withBackupLock(db, () => publish(db, now, root, false));
}
export function runManual(db: Db, now = new Date(), root = dataDir()) {
  return withBackupLock(db, () => publish(db, now, root, true));
}

async function publish(db: Db, now: Date, root: string, manual: boolean) {
  const { policy, changedAt } = readPolicy(root);
  const results = readResults(root);
  const { paths } = backupDestinations(root);
  const iso = now.toISOString(),
    today = toParisDate(iso);
  const slot = dueSlot(policy, now);
  // No retroactive job before the first configured window. Catch up after a missed run.
  const changed = toParisDate(changedAt) + "T" + toParisTime(changedAt);
  const firstStartup = changedAt === new Date(0).toISOString() && !results.local?.automatic;
  if (!manual && (slot.key < changed || (slot.day !== today && firstStartup))) return null;
  const ids = ["local", ...policy.targets].filter((id) => {
    const dir = paths.get(id);
    const last = results[id];
    return (
      manual ||
      !dir ||
      !last ||
      last.identity !== identity(dir) ||
      !last.automatic ||
      last.automatic < slot.key
    );
  });
  if (!ids.length) return null;

  const name = manual ? "complet_manuel_" + iso.replaceAll(":", "-") : "complet_" + slot.name;
  const temp = join(root, "." + randomUUID() + ".db");
  let snapshotReady = false,
    localFolder: string | null = null;
  try {
    for (const id of ids) {
      const dir = paths.get(id);
      const fingerprint = dir ? identity(dir) : "";
      const previous = results[id]?.identity === fingerprint ? results[id] : undefined;
      let completed = false;
      try {
        if (!dir) throw Error("Destination inconnue");
        if (id === "local") {
          await mkdir(dir, { recursive: true });
          if (!(await lstat(dir)).isDirectory()) throw Error("Dossier local invalide");
        } else await assertDestination(dir, root);
        const folder = join(dir, name);
        // Local copies stay readable for in-app restores. External ones never fall back to clear text.
        const key = id === "local" ? null : backupKey();
        let encrypted: boolean;
        if ((await readdir(dir)).includes(name)) {
          // Crash between publishing the folder and recording status. Never overwrite an existing set.
          ({ encrypted } = await verifyRecovery(folder));
        } else {
          if (!snapshotReady) {
            snapshot(db, temp);
            snapshotReady = true;
          }
          await assertFreeSpace(dir, await recoverySize(temp, join(root, "archives")));
          ({ encrypted } = await createRecovery(
            temp,
            join(root, "archives"),
            folder,
            undefined,
            key,
          ));
        }
        if (id === "local") {
          localFolder = folder;
          if (!manual)
            runBackup(db, now, dir, { folder, name: slot.name, keepDays: policy.keepDays });
        }
        completed = true;
        results[id] = {
          identity: fingerprint,
          lastSuccess: iso,
          lastAttempt: iso,
          folder: name,
          encrypted,
          automatic: manual ? previous?.automatic : slot.key,
        };
        if (!manual) await rotate(dir, addDays(today, -policy.keepDays), now);
      } catch (error) {
        console.error("Sauvegarde " + id, error);
        if (completed)
          results[id]!.error = "Copie vérifiée, ancienne sauvegarde à contrôler avant nettoyage.";
        else
          results[id] = {
            ...previous,
            identity: fingerprint,
            lastAttempt: iso,
            error: !dir
              ? "Destination non déclarée sur le serveur."
              : error instanceof AppError
                ? error.message
                : ((error as { space?: string }).space ??
                  "Échec de la copie. Vérifier le montage, les droits et l’espace disponible."),
          };
      }
      writeResults(root, results);
    }
  } finally {
    if (snapshotReady) await rm(temp, { force: true });
  }
  return localFolder;
}

/** A crash during a check can leave decrypted working files on the data volume. */
export function purgeWorkFolders(root = dataDir(), now = Date.now()) {
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (/^\.verify-[A-Za-z0-9]{6}$/.test(name) && lstatSync(path).mtimeMs < now - 86400000)
      rmSync(path, { recursive: true, force: true });
  }
}

// A failed target is retried independently on the next tick.
export function startBackups(db: Db, log: (msg: string) => void = console.log) {
  let checked = "";
  const tick = async () => {
    const day = toParisDate(new Date().toISOString());
    if (day !== checked)
      try {
        const count = purgeExpiredTrash(db);
        purgeSyncContacts(db);
        purgeProcessedMutations(db);
        purgeWorkFolders();
        purgeKnownDevices(db);
        const contacts = purgeEmergencyContacts(db);
        if (contacts) log("Contacts d’urgence périmés supprimés : " + contacts);
        const files = purgeMemberFiles(db);
        if (files) log("Suivi administratif, lignes de saisons échues supprimées : " + files);
        if (count) log("Corbeille, éléments arrivés à échéance supprimés : " + count);
        checked = day;
      } catch {
        console.error("Nettoyage quotidien différé.");
      }
    try {
      const f = await runNightly(db);
      if (f) {
        log("Sauvegarde complète vérifiée dans " + f);
      }
    } catch (e) {
      console.error("Sauvegarde différée", e);
    }
  };
  void tick();
  setInterval(tick, 15 * 60_000).unref();
}
