// Encryption of the recovery sets published outside the server. The key never enters /data or a copy.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppError } from "../errors.js";

const IV = 12;
const TAG = 16;

/** Null when encryption is not configured. A configured but unusable key always throws. */
export function backupKey(): Buffer | null {
  const path = process.env.BACKUP_KEY_FILE;
  if (!path) return null;
  let value = "";
  try {
    value = readFileSync(path, "utf8").trim();
  } catch {
    /* Same message as an invalid key: never expose the host path. */
  }
  if (!/^[a-f0-9]{64}$/i.test(value))
    throw new AppError(
      "CONFLICT",
      "Clé de chiffrement des copies externes absente ou invalide. Vérifier BACKUP_KEY_FILE sur le serveur.",
    );
  return Buffer.from(value, "hex");
}

export function encryptionState() {
  try {
    return backupKey() ? "on" : "off";
  } catch {
    return "error";
  }
}

const derive = (key: Buffer, salt: string, info: string, length: number) =>
  Buffer.from(hkdfSync("sha256", key, Buffer.from(salt, "hex"), info, length));
/** One key per set: a file cannot be moved from one copy to another. */
export const setKey = (key: Buffer, salt: string) => derive(key, salt, "aquapresence-backup", 32);
/** Public identifier, only used to tell a wrong key from a damaged copy. */
export const keyId = (key: Buffer) => derive(key, "", "aquapresence-backup-id", 8).toString("hex");

/** Writes iv, ciphertext and tag. Returns the SHA-256 of the original content. */
export async function seal(src: string | Buffer, dest: string, key: Buffer, name: string) {
  if (typeof src === "string" && !(await lstat(src)).isFile())
    throw new Error("Fichier ordinaire requis : " + src);
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(name));
  const hash = createHash("sha256");
  await pipeline(
    typeof src === "string" ? createReadStream(src) : Readable.from([src]),
    async function* (chunks: AsyncIterable<Buffer>) {
      yield iv;
      for await (const chunk of chunks) {
        hash.update(chunk);
        yield cipher.update(chunk);
      }
      cipher.final();
      yield cipher.getAuthTag();
    },
    createWriteStream(dest, { flags: "wx", mode: 0o600 }),
  );
  return hash.digest("hex");
}

/** The caller must discard `dest` on error: the tag is only checked at the end. */
export async function unseal(src: string, dest: string, key: Buffer, name: string) {
  const stat = await lstat(src);
  if (!stat.isFile() || stat.size < IV + TAG) throw new Error("Fichier chiffré incomplet.");
  const iv = Buffer.alloc(IV);
  const tag = Buffer.alloc(TAG);
  const file = await open(src);
  try {
    await file.read(iv, 0, IV, 0);
    await file.read(tag, 0, TAG, stat.size - TAG);
  } finally {
    await file.close();
  }
  const cipher = createDecipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(name));
  cipher.setAuthTag(tag);
  const empty = stat.size === IV + TAG;
  await pipeline(
    empty ? Readable.from([]) : createReadStream(src, { start: IV, end: stat.size - TAG - 1 }),
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) yield cipher.update(chunk);
      cipher.final();
    },
    createWriteStream(dest, { flags: "wx", mode: 0o600 }),
  );
}
