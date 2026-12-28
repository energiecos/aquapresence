import { createHash, randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { lstat, realpath } from "node:fs/promises";
import { z } from "zod";
import {
  addDays,
  backupPolicy,
  backupTargetId,
  backupTargetStatus,
  isoWeekday,
  toParisDate,
  toParisTime,
  type BackupPolicy,
  type BackupSettings,
} from "@aquapresence/shared";
import { dataDir } from "./archive.js";
import { AppError } from "../errors.js";
import { encryptionState } from "./backupCrypto.js";

const policyFile = "backup-schedule.json";
const statusFile = "backup-status.json";
const defaults: BackupPolicy = {
  frequency: "daily",
  time: "03:00",
  weekday: 1,
  keepDays: 14,
  targets: [],
};
const savedPolicy = z.object({ policy: backupPolicy, changedAt: z.iso.datetime() });
const storedStatus = backupTargetStatus.extend({ identity: z.string() });
const statuses = z.record(z.string(), storedStatus);
type Results = z.infer<typeof statuses>;

function read<T>(path: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    return schema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw new AppError(
      "INTERNAL_ERROR",
      "Fichier de paramétrage ou de suivi des sauvegardes illisible. Vérifier le volume de données.",
    );
  }
}
function atomicWrite(path: string, data: unknown) {
  const temp = path + "." + randomUUID() + ".partial";
  try {
    writeFileSync(temp, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600 });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
export const readResults = (root: string) => read(join(root, statusFile), statuses, {});
export const writeResults = (root: string, results: Results) =>
  atomicWrite(join(root, statusFile), results);
export const readPolicy = (root: string) =>
  read(join(root, policyFile), savedPolicy, {
    policy: defaults,
    changedAt: new Date(0).toISOString(),
  });

// Only host-provided absolute paths may be used. The administrator API accepts identifiers only.
export function backupDestinations(root: string) {
  const paths = new Map([["local", join(root, "backups")]]);
  try {
    const targets = z
      .record(backupTargetId, z.string().min(1))
      .parse(JSON.parse(process.env.BACKUP_TARGETS ?? "{}"));
    if (Object.keys(targets).length > 8) throw Error();
    const used = [resolve(root)];
    for (const [id, path] of Object.entries(targets)) {
      const dir = resolve(path);
      if (!isAbsolute(path) || dir === parse(dir).root || used.some((other) => overlap(other, dir)))
        throw Error();
      paths.set(id, dir);
      used.push(dir);
    }
    return { paths, configurationError: false };
  } catch {
    return { paths: new Map([["local", join(root, "backups")]]), configurationError: true };
  }
}

function inside(a: string, b: string) {
  const rel = relative(a, b);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
const overlap = (a: string, b: string) => inside(a, b) || inside(b, a);
export async function assertDestination(dir: string, root: string) {
  // Never recreate a missing NAS mount on the container's own filesystem.
  if (
    !(await lstat(dir)).isDirectory() ||
    relative(await realpath(dir), dir) !== "" ||
    overlap(await realpath(root), dir)
  )
    throw new Error("Destination non disponible.");
}
export const identity = (dir: string) => createHash("sha256").update(dir).digest("hex");

export function settings(root = dataDir(), now = new Date()): BackupSettings {
  const { policy, changedAt } = readPolicy(root);
  // Align with publish(): no missed job before the first scheduled window.
  // Allow one hour to finish. A manual export never counts as an automatic run.
  const due = dueSlot(policy, new Date(now.getTime() - 3600000));
  const changed = toParisDate(changedAt) + "T" + toParisTime(changedAt);
  const results = readResults(root);
  const { paths, configurationError } = backupDestinations(root);
  const ids = new Set([...paths.keys(), ...policy.targets]);
  return {
    policy,
    configurationError,
    encryption: encryptionState(),
    destinations: [...ids].map((id) => {
      const dir = paths.get(id);
      const result = results[id];
      // Never expose mount paths or path fingerprints to the browser.
      const status =
        dir && result?.identity === identity(dir) ? backupTargetStatus.parse(result) : undefined;
      const firstMorning =
        changedAt === new Date(0).toISOString() &&
        !status?.automatic &&
        due.day !== toParisDate(now.toISOString());
      const overdue =
        (id === "local" || policy.targets.includes(id)) &&
        !firstMorning &&
        due.key >= changed &&
        (!status?.automatic || status.automatic < due.key);
      return { id, available: !!dir, status, overdue };
    }),
  };
}
export function savePolicy(policy: BackupPolicy, root = dataDir(), now = new Date()) {
  const { paths } = backupDestinations(root);
  if (policy.targets.some((id) => !paths.has(id)))
    throw new AppError(
      "VALIDATION_ERROR",
      "Une destination doit être configurée sur le serveur avant son activation.",
    );
  atomicWrite(join(root, policyFile), { policy, changedAt: now.toISOString() });
}

// Most recent due slot, in wall-clock time. An ambiguous autumn hour has only one key.
export function dueSlot(policy: BackupPolicy, now: Date) {
  const iso = now.toISOString();
  const date = toParisDate(iso);
  const time = toParisTime(iso);
  let day = date;
  let start = policy.time;
  const multi = policy.frequency === "6h" || policy.frequency === "12h";
  if (multi) {
    const step = policy.frequency === "6h" ? 6 : 12;
    const anchor = Number(start.slice(0, 2)) % step;
    const starts = Array.from(
      { length: 24 / step },
      (_, i) => String(anchor + step * i).padStart(2, "0") + start.slice(2),
    );
    const prior = starts.filter((t) => t <= time).at(-1);
    if (!prior) day = addDays(day, -1);
    start = prior ?? starts.at(-1)!;
  } else if (policy.frequency === "weekly") {
    day = addDays(day, -((isoWeekday(day) - policy.weekday + 7) % 7));
    if (day === date && time < start) day = addDays(day, -7);
  } else if (time < start) day = addDays(day, -1);
  return { day, key: day + "T" + start, name: day + (multi ? "_" + start.replace(":", "-") : "") };
}
