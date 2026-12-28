import { eq } from "drizzle-orm";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Db, DbLike } from "../db/index.js";
import { adminMfa } from "../db/schema.js";
import { AppError } from "../errors.js";
import { dataDir } from "./archive.js";
import { audit } from "./audit.js";

export function findMfa(db: DbLike, userId: string) {
  return db.select().from(adminMfa).where(eq(adminMfa.userId, userId)).get();
}

// 160 random bits make exactly 32 Base32 symbols, without padding.
export function enrollment(username: string) {
  const key = randomBytes(20);
  let secret = "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = Array.from(key, (byte) => byte.toString(2).padStart(8, "0")).join("");
  for (let i = 0; i < bits.length; i += 5) secret += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  const uri = `otpauth://totp/AquaPresence:${encodeURIComponent(username)}?secret=${secret}&issuer=AquaPresence&algorithm=SHA1&digits=6&period=30`;
  return { key, secret, uri };
}

// RFC 6238, SHA-1 profile supported by authenticator apps.
export function totp(key: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function invalidCode(): never {
  throw new AppError(
    "INVALID_CREDENTIALS",
    "Code incorrect ou déjà utilisé. Essaie le code suivant ou un code de secours.",
  );
}

export function verifyStep(key: Buffer, otp: string, lastStep = -1) {
  if (!/^\d{6}$/.test(otp)) return invalidCode();
  const now = Math.floor(Date.now() / 30_000);
  for (const step of [now, now - 1, now + 1]) {
    if (step > lastStep && timingSafeEqual(Buffer.from(totp(key, step)), Buffer.from(otp)))
      return step;
  }
  return invalidCode();
}

export function hashCode(code: string) {
  return createHash("sha256").update(code.replace(/[\s-]/g, "").toUpperCase()).digest("hex");
}

export function recoveryCodes() {
  return Array.from({ length: 10 }, () =>
    randomBytes(10).toString("hex").toUpperCase().match(/.{5}/g)!.join("-"),
  );
}

// Always called inside the same transaction as session issuance or MFA removal.
export function consumeOtp(tx: DbLike, factor: typeof adminMfa.$inferSelect, otp: string) {
  const { userId, secret, lastStep, recoveryHashes } = factor;
  if (/^\d{6}$/.test(otp)) {
    const step = verifyStep(openMfa(userId, secret), otp, lastStep);
    tx.update(adminMfa).set({ lastStep: step }).where(eq(adminMfa.userId, userId)).run();
    return;
  }
  const hash = hashCode(otp);
  if (!recoveryHashes.includes(hash)) return invalidCode();
  tx.update(adminMfa)
    .set({ recoveryHashes: recoveryHashes.filter((x) => x !== hash) })
    .where(eq(adminMfa.userId, userId))
    .run();
  audit(tx, userId, "mfa.recovery", "user", userId);
}

let unavailable = false;
const testKey = process.env.NODE_ENV === "test" ? randomBytes(32) : null;
function key(create: boolean) {
  const external = process.env.MFA_KEY_FILE;
  if (testKey && !external) return testKey;
  const path = external || join(dataDir(), "mfa.key");
  if (!external && create && !existsSync(path))
    writeFileSync(path, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
  const value = readFileSync(path, "utf8").trim();
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error("Clé MFA invalide.");
  return Buffer.from(value, "hex");
}

export const mfaKeyState = () =>
  unavailable ? "error" : process.env.MFA_KEY_FILE ? "external" : "volume";

export function sealMfa(id: string, secret: Buffer) {
  if (unavailable) throw new AppError("CONFLICT", "Clé MFA à rétablir sur le serveur.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(true), iv);
  cipher.setAAD(Buffer.from(id));
  return (
    "v1:" +
    Buffer.concat([iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString(
      "base64",
    )
  );
}

function openMfa(id: string, value: string) {
  if (!value.startsWith("v1:")) return Buffer.from(value, "base64");
  try {
    const raw = Buffer.from(value.slice(3), "base64");
    const cipher = createDecipheriv("aes-256-gcm", key(false), raw.subarray(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(raw.subarray(-16));
    return Buffer.concat([cipher.update(raw.subarray(12, -16)), cipher.final()]);
  } catch {
    throw new AppError(
      "INVALID_CREDENTIALS",
      "Vérification indisponible. Utilise un code de secours ou contacte le responsable du serveur.",
    );
  }
}

export function protectFactors(db: Db) {
  unavailable = false;
  // A missing mounted file becomes an empty folder: say so now, not at the first enrolment.
  if (process.env.MFA_KEY_FILE)
    try {
      key(false);
    } catch {
      unavailable = true;
      console.error(
        "MFA_KEY_FILE absent, illisible ou incorrect (64 caractères hexadécimaux attendus). Restaurer la clé avant toute nouvelle inscription.",
      );
      return;
    }
  const factors = db.select().from(adminMfa).all();
  for (const f of factors)
    if (f.secret.startsWith("v1:")) {
      try {
        openMfa(f.userId, f.secret);
      } catch {
        unavailable = true;
        console.error(
          "Clé MFA absente ou incorrecte. Restaurer la clé avant toute nouvelle inscription.",
        );
        return;
      }
    }
  const legacy = factors.filter((f) => !f.secret.startsWith("v1:"));
  if (!legacy.length) return;
  db.$client.pragma("secure_delete = ON");
  db.transaction((tx) => {
    for (const f of legacy)
      tx.update(adminMfa)
        .set({ secret: sealMfa(f.userId, Buffer.from(f.secret, "base64")) })
        .where(eq(adminMfa.userId, f.userId))
        .run();
  });
  db.$client.pragma("wal_checkpoint(TRUNCATE)");
}
