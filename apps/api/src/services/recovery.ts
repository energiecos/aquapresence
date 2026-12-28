import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { AppError } from "../errors.js";
import { dataDir } from "./archive.js";
import { backupKey, keyId, seal, setKey, unseal } from "./backupCrypto.js";

const DATABASE = "data/aquapresence.db";
const SOURCE = "application.tar.gz";
const FORMAT = "AquaPresence/1";
const MANIFEST = "manifest.json";
// Encrypted set: same layout, every file sealed, the real manifest included. The outer one is public.
const SEALED = "AquaPresence/1-AES-256-GCM";
const SEALED_MANIFEST = "manifest.enc";
const sealedManifest = z.object({
  format: z.literal(SEALED),
  salt: z.string().regex(/^[a-f0-9]{64}$/),
  key: z.string(),
});

async function sha256(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function requireDirectory(path: string) {
  if (!(await lstat(path)).isDirectory()) throw new Error("Dossier attendu : " + path);
}

// Archive publication is an atomic rename of .pending-* to its final season name.
async function archiveFiles(root: string) {
  await requireDirectory(root);
  const files: string[] = [];
  for (const season of await readdir(root, { withFileTypes: true })) {
    if (season.name.startsWith(".")) continue;
    if (season.isSymbolicLink()) throw new Error("Lien interdit dans les archives.");
    if (!season.isDirectory()) continue;
    for (const file of await readdir(join(root, season.name), { withFileTypes: true })) {
      if (file.name.startsWith(".")) continue;
      if (file.isSymbolicLink()) throw new Error("Lien interdit dans les archives.");
      if (file.isFile()) files.push(season.name + "/" + file.name);
    }
  }
  return files.sort();
}

async function copyChecked(src: string, dest: string) {
  if (!(await lstat(src)).isFile()) throw new Error("Fichier ordinaire requis : " + src);
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(src, dest);
  const original = await sha256(src);
  if (original !== (await sha256(dest))) throw new Error("Copie incomplète : " + dest);
  return original;
}

/** Never follow paths supplied by an external manifest. Rebuild the list locally. */
async function setFiles(folder: string) {
  await requireDirectory(folder);
  await requireDirectory(join(folder, "data"));
  const files = [DATABASE];
  const archives = await archiveFiles(join(folder, "data/archives"));
  for (const file of archives) files.push("data/archives/" + file);
  if ((await readdir(folder)).includes(SOURCE)) files.push(SOURCE);
  return files;
}
async function readManifest(folder: string) {
  await requireDirectory(folder);
  const path = join(folder, MANIFEST);
  if (!(await lstat(path)).isFile()) throw new Error("Manifeste absent.");
  return JSON.parse(await readFile(path, "utf8"));
}

/** Gives a readable set. An encrypted one is opened on the server's own volume, then discarded. */
async function withReadable<T>(
  folder: string,
  use: (folder: string, encrypted: boolean) => Promise<T>,
) {
  const outer = await readManifest(folder);
  if (outer.format !== SEALED) return use(folder, false);
  const { salt, key: id } = sealedManifest.parse(outer);
  const key = backupKey();
  if (!key || keyId(key) !== id)
    throw new AppError(
      "CONFLICT",
      "Copie chiffrée avec une autre clé. Remettre la clé BACKUP_KEY_FILE utilisée à sa création.",
    );
  const files = await setFiles(folder);
  let total = 0;
  for (const name of files) total += (await lstat(join(folder, name))).size;
  await assertFreeSpace(dataDir(), total);
  const temp = await mkdtemp(join(dataDir(), ".verify-"));
  try {
    const own = setKey(key, salt);
    await mkdir(join(temp, "data/archives"), { recursive: true });
    await unseal(join(folder, SEALED_MANIFEST), join(temp, MANIFEST), own, MANIFEST);
    for (const name of files) {
      await mkdir(dirname(join(temp, name)), { recursive: true });
      await unseal(join(folder, name), join(temp, name), own, name);
    }
    return await use(temp, true);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export const verifyRecovery = (folder: string) =>
  withReadable(folder, async (plain, encrypted) => ({ ...(await verifyPlain(plain)), encrypted }));

async function verifyPlain(folder: string) {
  const files = await setFiles(folder);
  const manifest = await readManifest(folder);
  if (
    manifest.format !== FORMAT ||
    typeof manifest.version !== "string" ||
    !manifest.sha256 ||
    Object.keys(manifest.sha256).length !== files.length
  )
    throw new Error("Sauvegarde incomplète ou format inconnu.");
  for (const name of files) {
    const path = join(folder, name);
    if (!(await lstat(path)).isFile() || (await sha256(path)) !== manifest.sha256[name])
      throw new Error("Échec du contrôle SHA-256 de " + name);
  }
  const db = new Database(join(folder, DATABASE), { readonly: true, fileMustExist: true });
  try {
    if (
      db.pragma("integrity_check", { simple: true }) !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get() ||
      db.prepare("SELECT 1 FROM auth_sessions LIMIT 1").get()
    )
      throw new Error("Base de secours invalide.");
  } finally {
    db.close();
  }
  return {
    version: manifest.version as string,
    createdAt: manifest.createdAt as string,
    files,
  };
}

/** Bytes a recovery set will take: snapshot, season archives and the build sources. */
export async function recoverySize(
  snapshot: string,
  archives: string,
  source = process.env.RECOVERY_SOURCE,
) {
  const files = await archiveFiles(archives).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT" && e.path === archives) return [];
    throw e;
  });
  let total = (await lstat(snapshot)).size;
  for (const file of files) total += (await lstat(join(archives, file))).size;
  if (source) total += (await lstat(source)).size;
  return total;
}

const MiB = 1024 * 1024;
/** Refuses to start a copy that would fill the target: a full volume also stops the database. */
export async function assertFreeSpace(dir: string, need: number) {
  const disk = await statfs(dir);
  const free = disk.bavail * disk.bsize;
  const wanted = Math.ceil(need * 1.1) + 64 * MiB;
  if (free < wanted)
    throw Object.assign(new Error("Espace insuffisant"), {
      space: `Espace insuffisant : ${Math.floor(free / MiB)} Mio libres, ${Math.ceil(wanted / MiB)} Mio nécessaires. Libérer de la place ou réduire la conservation.`,
    });
}

/** Publish a self-contained recovery set only when all checks pass. With a key, only ciphertext is written. */
export async function createRecovery(
  snapshot: string,
  archives: string,
  folder: string,
  source = process.env.RECOVERY_SOURCE,
  key: Buffer | null = null,
) {
  const salt = randomBytes(32).toString("hex");
  const own = key && setKey(key, salt);
  const put = async (src: string, name: string) => {
    const dest = join(temp, name);
    if (!own) return copyChecked(src, dest);
    await mkdir(dirname(dest), { recursive: true });
    return seal(src, dest, own, name);
  };
  const temp = await mkdtemp(join(dirname(folder), ".recovery-"));
  try {
    const { version } = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    );
    const hashes: Record<string, string> = {};
    hashes[DATABASE] = await put(snapshot, DATABASE);
    await mkdir(join(temp, "data/archives"));
    const files = await archiveFiles(archives).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT" && e.path === archives) return [];
      throw e;
    });
    for (const file of files) {
      const name = "data/archives/" + file;
      hashes[name] = await put(join(archives, file), name);
    }
    if (source) hashes[SOURCE] = await put(source, SOURCE);
    const manifest = {
      format: FORMAT,
      version,
      createdAt: new Date().toISOString(),
      sha256: hashes,
    };
    const text = JSON.stringify(manifest, null, 2) + "\n";
    if (key && own) {
      await seal(Buffer.from(text), join(temp, SEALED_MANIFEST), own, MANIFEST);
      const outer = { format: SEALED, salt, key: keyId(key) };
      await writeFile(join(temp, MANIFEST), JSON.stringify(outer, null, 2) + "\n");
    } else await writeFile(join(temp, MANIFEST), text);
    const result = await verifyRecovery(temp);
    await rename(temp, folder);
    return result;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Extract verified data to a new directory. Never replace a live database or its WAL. */
export const restoreRecovery = (folder: string, dest: string) =>
  withReadable(folder, (plain) => restorePlain(plain, dest));

async function restorePlain(folder: string, dest: string) {
  const { files, version, createdAt } = await verifyPlain(folder);
  await mkdir(dest, { mode: 0o700 });
  try {
    await mkdir(join(dest, "archives"));
    for (const name of files) {
      if (name.startsWith("data/"))
        await copyChecked(join(folder, name), join(dest, name.slice("data/".length)));
    }
    return { version, createdAt };
  } catch (error) {
    await rm(dest, { recursive: true, force: true });
    throw error;
  }
}
