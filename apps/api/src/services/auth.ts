import { createHash, randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { hash, verify } from "@node-rs/argon2";
import {
  createUserInput,
  delegationSchema,
  passwordSchema,
  IDLE_TIMEOUT_MS,
  userSchema,
  uuidv7,
} from "@aquapresence/shared";
import { eq, lte } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import {
  adminMfa,
  deviceLocks,
  devicePush,
  calendarFeeds,
  authSessions,
  userDelegations,
  users,
} from "../db/schema.js";
import { AppError } from "../errors.js";

export { IDLE_TIMEOUT_MS };
export const DEMO_PASSWORD = "demo-aquapresence";
// Include the literal placeholder shipped in the old Compose example.
const PUBLIC_PASSWORDS = [DEMO_PASSWORD, "remplacer-par-10-caracteres-minimum"];
export const canonicalName = (s: string) => s.trim().normalize("NFKC").toLowerCase();
const commonPasswords = new Set([
  "123456789012345",
  "1234567890123456",
  "12345678901234567890",
  "passwordpassword",
  "motdepassemotdepasse",
  "azertyuiopqsdfgh",
  "qwertyuiopasdfgh",
  "aquapresence1234",
  "changemechangeme",
]);
export function weakPassword(username: string, password: string) {
  const key = canonicalName(password);
  const name = canonicalName(username);
  return (
    commonPasswords.has(key) || /^(.)\1+$/u.test(key) || (name.length >= 4 && key.includes(name))
  );
}
export const isPublicPassword = (password: string) => PUBLIC_PASSWORDS.includes(password);
const DAY_MS = 86_400_000;

export type AuthUser = ReturnType<typeof toUser>;

/** Public shape: zod strips `passwordHash`. */
export const toUser = (row: typeof users.$inferSelect, db: DbLike) => {
  const grants =
    row.role === "coach" &&
    db.select().from(userDelegations).where(eq(userDelegations.userId, row.id)).get()?.grants;
  return userSchema.parse(grants ? { ...row, ...delegationSchema.parse(grants) } : row);
};

export const privileged = (actor: AuthUser) =>
  actor.role === "admin" || !!actor.permissions?.length;
export function requiresMfa(db: DbLike, actor: AuthUser) {
  return (
    process.env.REQUIRE_PRIVILEGED_MFA === "true" &&
    privileged(actor) &&
    !db.select({ id: adminMfa.userId }).from(adminMfa).where(eq(adminMfa.userId, actor.id)).get()
  );
}
export function ownProfile(db: DbLike, user: AuthUser) {
  if (requiresMfa(db, user)) return { ...user, mustSetupMfa: true };
  if (
    !privileged(user) &&
    db.select({ id: adminMfa.userId }).from(adminMfa).where(eq(adminMfa.userId, user.id)).get()
  )
    return { ...user, hasOwnFactor: true };
  return user;
}

export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 }); // Argon2id
/** Malformed hashes (e.g. a placeholder) simply fail to verify. */
export const verifyPassword = (hashed: string, password: string) =>
  verify(hashed, password).catch(() => false);

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const expiry = () => new Date(Date.now() + IDLE_TIMEOUT_MS).toISOString();

/** Generic label ("iPhone · Safari") to recognise a device. The full user agent is never stored. */
export function deviceName(agent = ""): string | null {
  const pick = (rules: [RegExp, string][]) => rules.find(([rule]) => rule.test(agent))?.[1];
  const system = pick([
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/Macintosh/, "Mac"],
    [/CrOS/, "Chromebook"],
    [/Linux/, "Linux"],
  ]);
  const browser = pick([
    [/Edg(e|A|iOS)?\//, "Edge"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/OPR\//, "Opera"],
    [/Firefox\/|FxiOS\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  return [system, browser].filter(Boolean).join(" · ") || null;
}

/** Returns the raw token (cookie value); only its hash is stored. */
export function createSession(db: DbLike, userId: string, agent?: string): string {
  const token = randomBytes(32).toString("base64url");
  const now = new Date().toISOString();
  db.delete(authSessions).where(lte(authSessions.expiresAt, now)).run();
  db.insert(authSessions)
    .values({
      id: uuidv7(),
      userId,
      tokenHash: sha256(token),
      expiresAt: expiry(),
      createdAt: now,
      lastSeenAt: now,
      device: deviceName(agent),
    })
    .run();
  return token;
}

/** User behind a token, or null (unknown, expired, inactive account). */
export function findSession(db: DbLike, token: string) {
  const row = db
    .select({ session: authSessions, user: users })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(eq(authSessions.tokenHash, sha256(token)))
    .get();
  if (!row) return null;
  // Also constrain cookies issued by builds that stored a 30-day expiration.
  const remainingMs =
    Math.min(
      Date.parse(row.session.expiresAt),
      Date.parse(row.session.lastSeenAt) + IDLE_TIMEOUT_MS,
      Date.parse(row.session.createdAt) + (row.user.role === "admin" ? DAY_MS / 2 : 30 * DAY_MS),
    ) - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    db.delete(authSessions).where(eq(authSessions.id, row.session.id)).run();
    return null;
  }
  if (!row.user.active) return null;
  return { user: ownProfile(db, toUser(row.user, db)), remainingMs };
}

/** Only an explicit user interaction can extend an authenticated session. */
export function recordActivity(db: DbLike, token: string) {
  if (!findSession(db, token)) throw new AppError("UNAUTHENTICATED");
  db.update(authSessions)
    .set({ lastSeenAt: new Date().toISOString(), expiresAt: expiry() })
    .where(eq(authSessions.tokenHash, sha256(token)))
    .run();
}

export function revokeSession(db: DbLike, token: string): void {
  db.delete(authSessions)
    .where(eq(authSessions.tokenHash, sha256(token)))
    .run();
}

export function revokeUserSessions(db: DbLike, userId: string): void {
  db.delete(deviceLocks).where(eq(deviceLocks.userId, userId)).run();
  db.delete(devicePush).where(eq(devicePush.userId, userId)).run();
  db.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId)).run();
  db.delete(authSessions).where(eq(authSessions.userId, userId)).run();
}

/** Recheck access after an asynchronous hash, inside the write transaction. */
export function assertCurrentSession(db: DbLike, token: string, actor: AuthUser) {
  const current = findSession(db, token)?.user;
  if (
    !current ||
    current.id !== actor.id ||
    current.role !== actor.role ||
    current.mustChangePassword !== actor.mustChangePassword
  ) {
    throw new AppError("UNAUTHENTICATED");
  }
}

export function assertFreshAdmin(db: DbLike, token: string, actor: AuthUser) {
  assertCurrentSession(db, token, actor);
  const row = db
    .select({ createdAt: authSessions.createdAt })
    .from(authSessions)
    .where(eq(authSessions.tokenHash, sha256(token)))
    .get();
  const age = Date.now() - Date.parse(row?.createdAt ?? "");
  if (actor.role !== "admin" || !Number.isFinite(age) || age < 0 || age >= 5 * 60_000)
    throw new AppError(
      "FORBIDDEN",
      "Action sensible : ouvre « Confirmer mon identité » sur cette page, puis recommence.",
    );
}
/** Creates the first admin (must change password) when none exists. Returns whether an admin exists afterwards. */
export async function ensureInitialAdmin(
  db: Db,
  username?: string,
  password?: string,
): Promise<boolean> {
  const admins = db
    .select({ active: users.active })
    .from(users)
    .where(eq(users.role, "admin"))
    .all();
  if (admins.length) return admins.some(({ active }) => active);
  if (!username || !password) return false;
  const login = createUserInput.shape.username.safeParse(username);
  if (!login.success) throw new Error("ADMIN_INITIAL_USERNAME doit contenir 3 à 50 caractères.");
  if (
    !passwordSchema.safeParse(password).success ||
    isPublicPassword(password) ||
    weakPassword(login.data, password)
  ) {
    throw new Error(
      "Mot de passe initial invalide. Choisir un secret unique de 15 à 200 caractères.",
    );
  }
  const now = new Date().toISOString();
  db.insert(users)
    .values({
      id: uuidv7(),
      username: login.data,
      displayName: "Administrateur",
      passwordHash: await hashPassword(password),
      role: "admin",
      mustChangePassword: true,
      active: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return true;
}

/** The installation password is still readable next to the application. */
export function initialSecretLeft(env: NodeJS.ProcessEnv = process.env) {
  if (env.ADMIN_INITIAL_PASSWORD) return true;
  const file = env.ADMIN_INITIAL_PASSWORD_FILE;
  if (!file) return false;
  try {
    return !!statSync(file, { throwIfNoEntry: false })?.size;
  } catch {
    return true;
  }
}

/** Mistakes made here lock the first administrator out, so each one says what to correct. */
function readInitialPassword(file: string) {
  const label = "secrets/admin_password.txt (ADMIN_INITIAL_PASSWORD_FILE)";
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") throw new Error(`${label} introuvable. Créer ce fichier et le monter.`);
    if (code === "EISDIR")
      throw new Error(
        `${label} est un dossier : Docker l’a créé car le fichier manquait. Arrêter le projet, supprimer ce dossier, créer le fichier puis redémarrer.`,
      );
    throw new Error(
      `${label} illisible par l’utilisateur du conteneur (${process.getuid?.() ?? "?"}). Corriger les droits du fichier.`,
    );
  }
  // A Windows editor may add an invisible mark, or save in UTF-16: nobody could type the result.
  const password = text.replace(/^\uFEFF/, "").replace(/[\r\n]+$/, "");
  if (/[\0\uFFFD\r\n]/.test(password))
    throw new Error(`${label} mal enregistré. Une seule ligne de texte, encodage UTF-8.`);
  if (!password) throw new Error(`${label} vide. Y écrire un mot de passe de 15 à 200 caractères.`);
  return password;
}

/** Secrets are only required for a fresh database. Never log the supplied value. */
export async function initializeAccounts(db: Db, env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV === "production") {
    // Refuse existing demo accounts too, including clients with a valid demo session cookie.
    const hashes = db
      .selectDistinct({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.active, true))
      .all();
    for (const { hash } of hashes) {
      for (const knownPassword of PUBLIC_PASSWORDS) {
        if (await verifyPassword(hash, knownPassword)) {
          throw new Error(
            "Un compte actif utilise un mot de passe de démonstration ou d’exemple. Utiliser une base dédiée ou réinitialiser ce mot de passe.",
          );
        }
      }
    }
  }
  const file = env.ADMIN_INITIAL_PASSWORD_FILE;
  if (await ensureInitialAdmin(db)) {
    if (env.NODE_ENV === "production" && initialSecretLeft(env))
      console.warn(
        "Administrateur déjà initialisé. Retirer le secret initial et son montage après avoir changé le mot de passe.",
      );
    return;
  }
  if (env.NODE_ENV === "production" && env.ADMIN_INITIAL_PASSWORD)
    throw new Error("Utiliser uniquement ADMIN_INITIAL_PASSWORD_FILE en production.");
  if (file && env.ADMIN_INITIAL_PASSWORD) {
    throw new Error("Choisir ADMIN_INITIAL_PASSWORD ou ADMIN_INITIAL_PASSWORD_FILE.");
  }
  const password = file ? readInitialPassword(file) : env.ADMIN_INITIAL_PASSWORD;
  if (!(await ensureInitialAdmin(db, env.ADMIN_INITIAL_USERNAME, password))) {
    const message =
      "Aucun administrateur actif. Pour la première installation, définir ADMIN_INITIAL_USERNAME et ADMIN_INITIAL_PASSWORD_FILE.";
    if (env.NODE_ENV === "production") throw new Error(message);
    console.warn(message);
  }
}
