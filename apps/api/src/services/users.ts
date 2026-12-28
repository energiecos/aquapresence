import {
  clubWide,
  delegationSchema,
  uuidv7,
  type CreateUserInput,
  type Delegation,
  type UpdateUserInput,
} from "@aquapresence/shared";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type { Db, DbLike } from "../db/index.js";
import { adminMfa, groups, sessions, userDelegations, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { applyAssignment } from "./assignment.js";
import { audit } from "./audit.js";
import {
  assertFreshAdmin,
  canonicalName,
  hashPassword,
  revokeUserSessions,
  toUser,
  type AuthUser,
} from "./auth.js";
import { requestErase } from "./knownDevices.js";
import { notStarted } from "./sessionFactory.js";

/** 16 URL-safe chars. Shown once to the admin, then only its hash exists. */
const newTemporaryPassword = () => randomBytes(12).toString("base64url");

const getUser = (db: DbLike, id: string) => {
  const row = db.select().from(users).where(eq(users.id, id)).get();
  if (!row) throw new AppError("NOT_FOUND", "Compte introuvable.");
  return row;
};

export const listUsers = (db: Db) =>
  db
    .select()
    .from(users)
    .orderBy(users.displayName)
    .all()
    .map((row) => toUser(row, db));

function setDelegation(db: DbLike, user: typeof users.$inferSelect, input: Delegation) {
  const before = db
    .select()
    .from(userDelegations)
    .where(eq(userDelegations.userId, user.id))
    .get()?.grants;
  const grants = delegationSchema.parse({ ...before, ...delegationSchema.parse(input) });
  if (
    user.role === "admin" &&
    (input.permissions?.length || input.staffProfile || input.grantGroups)
  )
    throw new AppError("VALIDATION_ERROR", "Un administrateur dispose déjà de tous les droits.");
  if (
    user.role === "coach" &&
    (input.grantGroups !== undefined || input.permissions !== undefined) &&
    grants.grantGroups != null &&
    grants.permissions?.some(clubWide)
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "La trésorerie, les fermetures et les annonces concernent tout le club. Retire ces droits ou la restriction de groupes.",
    );
  const needed =
    user.role === "coach" &&
    (grants.permissions?.length ||
      (grants.staffProfile && grants.staffProfile !== "coach") ||
      grants.grantGroups != null);
  if (!needed && !before) return false;
  if (needed && JSON.stringify(before) === JSON.stringify(grants)) return false;
  if (needed)
    db.insert(userDelegations)
      .values({ userId: user.id, grants })
      .onConflictDoUpdate({ target: userDelegations.userId, set: { grants } })
      .run();
  else db.delete(userDelegations).where(eq(userDelegations.userId, user.id)).run();
  return true;
}

export async function createUser(db: Db, admin: AuthUser, token: string, input: CreateUserInput) {
  const temporaryPassword = newTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date().toISOString();
  const row = db.transaction((tx) => {
    assertFreshAdmin(tx, token, admin);
    if (
      tx
        .select({ username: users.username })
        .from(users)
        .all()
        .some((u) => canonicalName(u.username) === canonicalName(input.username))
    ) {
      throw new AppError("CONFLICT", "Cet identifiant est déjà utilisé.");
    }
    const created = tx
      .insert(users)
      .values({
        id: uuidv7(),
        username: input.username,
        displayName: input.displayName,
        role: input.role,
        passwordHash,
        mustChangePassword: true,
        active: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    setDelegation(tx, created, input);
    audit(tx, admin.id, "user.create", "user", created.id, {
      username: input.username,
      role: input.role,
      ...delegationSchema.parse(input),
    });
    return created;
  });
  return { user: toUser(row, db), temporaryPassword };
}

/**
 * Deactivation: sessions revoked, FUTURE unlocked sessions of the coach become free,
 * locked ones stay and are returned so the admin can reassign them.
 */
export function updateUser(
  db: Db,
  admin: AuthUser,
  token: string,
  id: string,
  input: UpdateUserInput,
) {
  if (id === admin.id && (input.active === false || (input.role && input.role !== "admin"))) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Tu ne peux pas désactiver ou rétrograder ton propre compte.",
    );
  }
  const out = db.transaction((tx) => {
    assertFreshAdmin(tx, token, admin);
    const before = getUser(tx, id);
    if (input.expectedUpdatedAt && before.updatedAt !== input.expectedUpdatedAt)
      throw new AppError(
        "CONFLICT",
        "Ce compte a changé. Recharge les informations avant de modifier ses accès.",
      );
    const deactivating = before.active && input.active === false;
    const user = tx
      .update(users)
      .set({
        displayName: input.displayName,
        role: input.role,
        active: input.active,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, id))
      .returning()
      .get();
    audit(tx, admin.id, deactivating ? "user.deactivate" : "user.update", "user", id, input);
    const delegationChanged = setDelegation(tx, user, input);
    if (delegationChanged || deactivating || user.role !== before.role) revokeUserSessions(tx, id);
    if (!deactivating) return { user, freedSessions: 0, lockedSessions: [] };
    const future = tx
      .select({ session: sessions, groupName: groups.name })
      .from(sessions)
      .innerJoin(groups, eq(groups.id, sessions.groupId))
      .where(and(eq(sessions.coachId, id), notStarted()))
      .all();
    let freedSessions = 0;
    for (const { session } of future.filter((f) => !f.session.coachLocked)) {
      applyAssignment(tx, session, { coachId: null, locked: false }, admin.id, "user.deactivated");
      freedSessions++;
    }
    const lockedSessions = future
      .filter((f) => f.session.coachLocked)
      .map(({ session: s, groupName }) => ({
        id: s.id,
        groupId: s.groupId,
        groupName,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
      }));
    return { user, freedSessions, lockedSessions };
  });
  return { ...out, user: toUser(out.user, db) };
}

function replacePassword(tx: DbLike, id: string, passwordHash: string) {
  tx.update(users)
    .set({ passwordHash, mustChangePassword: true, updatedAt: new Date().toISOString() })
    .where(eq(users.id, id))
    .run();
  revokeUserSessions(tx, id);
}

export async function resetPassword(db: Db, admin: AuthUser, token: string, id: string) {
  if (id === admin.id) {
    throw new AppError("VALIDATION_ERROR", "Modifie ton propre mot de passe depuis ton profil.");
  }
  const temporaryPassword = newTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  db.transaction((tx) => {
    assertFreshAdmin(tx, token, admin);
    if (!getUser(tx, id).active) throw new AppError("VALIDATION_ERROR", "Ce compte est désactivé.");
    replacePassword(tx, id, passwordHash);
    audit(tx, admin.id, "user.reset-password", "user", id);
  });
  return { temporaryPassword };
}

/** Lost phone: closes every session and device of an account. The password stays valid. */
export function signOutUser(db: Db, admin: AuthUser, token: string, id: string, erase = false) {
  if (id === admin.id)
    throw new AppError("VALIDATION_ERROR", "Déconnecte tes autres appareils depuis ton profil.");
  db.transaction((tx) => {
    assertFreshAdmin(tx, token, admin);
    getUser(tx, id);
    revokeUserSessions(tx, id);
    if (erase) audit(tx, admin.id, "user.erase", "user", id, { devices: requestErase(tx, id) });
    else audit(tx, admin.id, "user.sign-out", "user", id);
  });
  return { ok: true };
}

/** Local recovery only. No HTTP endpoint and no reactivation or elevation of privileges. */
export async function recoverAdmin(db: Db, username: string, resetMfa = false) {
  const temporaryPassword = newTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  db.transaction((tx) => {
    const row = tx.select().from(users).where(eq(users.username, username)).get();
    const hasFactor =
      row &&
      resetMfa &&
      tx.select({ id: adminMfa.userId }).from(adminMfa).where(eq(adminMfa.userId, row.id)).get();
    if (!row?.active || (row.role !== "admin" && !hasFactor)) {
      throw new AppError("NOT_FOUND", "Aucun administrateur actif avec cet identifiant.");
    }
    replacePassword(tx, row.id, passwordHash);
    if (resetMfa) {
      tx.delete(adminMfa).where(eq(adminMfa.userId, row.id)).run();
      audit(tx, row.id, "mfa.reset", "user", row.id);
    }
    audit(
      tx,
      row.id,
      row.role === "admin" ? "user.recover-admin" : "user.recover-factor",
      "user",
      row.id,
    );
  });
  return temporaryPassword;
}
