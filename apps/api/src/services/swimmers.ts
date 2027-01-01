// Swimmer cards: a coach manages those of their own teams, the office all of them. Every action is audited.
import { canAccess, type CreateSwimmerInput, type UpdateSwimmerInput } from "@aquapresence/shared";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import {
  attendance,
  enrollments,
  groups,
  memberFiles,
  seasons,
  sessions,
  swimmers,
  trials,
  watchContacts,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireTeam } from "./access.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { checkCapacity } from "./capacity.js";
import { rememberDeletion } from "./trash.js";

/** Coaches read an emergency contact on an active card only, and see only the year, including on sync pulls and after editing a swimmer. */
export function visibleSwimmer(user: AuthUser, row: typeof swimmers.$inferSelect) {
  if (user.role === "admin") return row;
  const card = row.archived ? { ...row, emergency: null } : row;
  return row.birthDate ? { ...card, birthDate: null, birthDatePrivate: true } : card;
}

const assertGroup = (db: Db, id: string) => {
  if (
    !db
      .select({ id: groups.id })
      .from(groups)
      .where(and(eq(groups.id, id), eq(groups.archived, false)))
      .get()
  ) {
    throw new AppError("NOT_FOUND", "Groupe introuvable ou archivé.");
  }
};

function birthFields(
  user: AuthUser,
  input: UpdateSwimmerInput,
  current?: typeof swimmers.$inferSelect,
) {
  const { birthDate, birthYear, emergency } = input;
  if (emergency !== undefined && user.role !== "admin")
    throw new AppError("FORBIDDEN", "Le contact d’urgence est géré par le bureau.");
  if (birthDate !== undefined) {
    if (user.role !== "admin") throw new AppError("FORBIDDEN");
    const year = birthDate ? Number(birthDate.slice(0, 4)) : (birthYear ?? null);
    if (birthYear !== undefined && birthYear !== year) {
      throw new AppError("VALIDATION_ERROR", "Année et date de naissance incompatibles.");
    }
    return { birthDate, birthYear: year };
  }
  if (current?.birthDate && birthYear !== undefined && birthYear !== current.birthYear) {
    throw new AppError("CONFLICT", "La date complète doit être modifiée par un administrateur.");
  }
  return {};
}

/** Call inside the transaction that validated the group. Keep personal details out of the audit log. */
export function insertSwimmer(
  tx: DbLike,
  user: AuthUser,
  input: CreateSwimmerInput,
  source: "manual" | "csv" | "enrollment",
) {
  const now = new Date().toISOString();
  const swimmer = tx
    .insert(swimmers)
    .values({
      ...input,
      birthYear: input.birthYear ?? null,
      ...birthFields(user, input),
      notes: input.notes ?? null,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.id,
    })
    .onConflictDoNothing()
    .returning()
    .get();
  if (!swimmer) throw new AppError("CONFLICT");
  if (source === "manual") checkCapacity(tx, input.groupId);
  audit(tx, user.id, "swimmer.create", "swimmer", swimmer.id, { groupId: input.groupId, source });
  return visibleSwimmer(user, swimmer);
}

const onTrial = (tx: DbLike, id: string) =>
  !!tx.select({ id: trials.swimmerId }).from(trials).where(eq(trials.swimmerId, id)).get();
export function assertNotOnTrial(tx: DbLike, id: string) {
  if (onTrial(tx, id))
    throw new AppError(
      "CONFLICT",
      "Ce nageur est à l’essai. Termine d’abord l’essai depuis « Nageurs à l’essai ».",
    );
}

/** The card of a swimmer who tries another group: only their own team, or the office, may send them. */
export function trialSource(tx: DbLike, user: AuthUser, id: string, groupId: string) {
  const source = tx
    .select()
    .from(swimmers)
    .where(and(eq(swimmers.id, id), eq(swimmers.archived, false), isNull(swimmers.deletedAt)))
    .get();
  if (!source) throw new AppError("NOT_FOUND", "Nageur introuvable.");
  if (!canAccess(user, "trials")) requireTeam(tx, user, source.groupId);
  assertNotOnTrial(tx, id);
  const person = tx.select().from(enrollments).where(eq(enrollments.swimmerId, id)).get();
  const there =
    source.groupId === groupId ||
    (person &&
      tx
        .select({ id: swimmers.id })
        .from(swimmers)
        .innerJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
        .where(
          and(
            eq(enrollments.personId, person.personId),
            eq(enrollments.seasonId, person.seasonId),
            eq(swimmers.groupId, groupId),
            eq(swimmers.archived, false),
            isNull(swimmers.deletedAt),
          ),
        )
        .get());
  if (there) throw new AppError("CONFLICT", "Ce nageur est déjà inscrit dans ce groupe.");
  const running = tx
    .select({ id: trials.swimmerId })
    .from(trials)
    .innerJoin(swimmers, eq(swimmers.id, trials.swimmerId))
    .where(and(eq(trials.sourceId, id), eq(swimmers.archived, false)))
    .get();
  if (running) throw new AppError("CONFLICT", "Un essai est déjà en cours pour ce nageur.");
  return source;
}

/** Same person, two cards: name, birth and emergency contact come from the first one. */
export const copyIdentity = (tx: DbLike, from: typeof swimmers.$inferSelect, id: string) =>
  tx
    .update(swimmers)
    .set({
      firstName: from.firstName,
      lastName: from.lastName,
      birthYear: from.birthYear,
      birthDate: from.birthDate,
      emergency: from.emergency,
      away: from.away ?? undefined, // the other team may be the one that was told
    })
    .where(eq(swimmers.id, id))
    .run();

/** Call inside the transaction that has just created the card. */
export function openTrial(
  tx: DbLike,
  user: AuthUser,
  card: { id: string; groupId: string },
  source?: typeof swimmers.$inferSelect,
) {
  if (source) copyIdentity(tx, source, card.id);
  tx.insert(trials)
    .values({
      swimmerId: card.id,
      sourceId: source?.id,
      proposedBy: user.id,
      createdAt: new Date().toISOString(),
    })
    .run();
  audit(tx, user.id, "trial.create", "swimmer", card.id, {
    groupId: card.groupId,
    from: source?.groupId ?? null,
  });
}

/** A coach never registers alone: their new swimmers are on trial, whatever their app says. */
export function createSwimmer(
  db: Db,
  user: AuthUser,
  { trial, sourceId, ...input }: CreateSwimmerInput,
) {
  return db.transaction((tx) => {
    const source = sourceId ? trialSource(tx, user, sourceId, input.groupId) : undefined;
    if (!source) requireTeam(tx, user, input.groupId);
    assertGroup(db, input.groupId);
    const swimmer = insertSwimmer(tx, user, input, "manual");
    if (!source && !trial && user.role === "admin") return swimmer;
    openTrial(tx, user, input, source);
    return { ...swimmer, trial: true };
  });
}

/** One audit entry per kind of change: swimmer.move, swimmer.archive / unarchive, swimmer.update. */
export function updateSwimmer(db: Db, user: AuthUser, id: string, input: UpdateSwimmerInput) {
  const cur = db.select().from(swimmers).where(eq(swimmers.id, id)).get();
  if (!cur || cur.deletedAt) throw new AppError("NOT_FOUND", "Nageur introuvable.");
  requireTeam(db, user, cur.groupId);
  if (input.groupId) requireTeam(db, user, input.groupId);
  const { groupId, archived, ...fields } = input;
  if (groupId !== undefined) assertGroup(db, groupId);
  const moved = groupId !== undefined && groupId !== cur.groupId;
  if (moved) {
    assertNotOnTrial(db, id);
    // Otherwise a coach of both groups would skip the approval of the lead coach and the office.
    if (!canAccess(user, "trials"))
      throw new AppError(
        "FORBIDDEN",
        "Un changement de groupe passe par un essai, validé par le référent et le président.",
      );
  }
  const enrollment = db.select().from(enrollments).where(eq(enrollments.swimmerId, id)).get();
  if (enrollment && moved)
    throw new AppError(
      "CONFLICT",
      "Cette inscription est datée. Passe par le dossier individuel pour un transfert.",
    );
  const identity =
    fields.firstName !== undefined ||
    fields.lastName !== undefined ||
    fields.birthDate !== undefined ||
    fields.birthYear !== undefined ||
    fields.emergency !== undefined;
  if (enrollment && identity && user.role !== "admin")
    throw new AppError(
      "FORBIDDEN",
      "La correction de cette identité partagée est réservée au bureau.",
    );
  const archivedChanged = archived !== undefined && archived !== cur.archived;
  const edited = Object.values(fields).some((v) => v !== undefined);
  return db.transaction((tx) => {
    const swimmer = tx
      .update(swimmers)
      .set({
        ...input,
        ...birthFields(user, input, cur),
        updatedAt: new Date().toISOString(),
        updatedBy: user.id,
      })
      .where(and(eq(swimmers.id, id), isNull(swimmers.deletedAt)))
      .returning()
      .get();
    if (moved || (archivedChanged && !archived)) checkCapacity(tx, swimmer.groupId);
    if (enrollment && identity) {
      const ids = tx
        .select({ id: enrollments.swimmerId })
        .from(enrollments)
        .where(eq(enrollments.personId, enrollment.personId));
      tx.update(swimmers)
        .set({
          firstName: swimmer.firstName,
          lastName: swimmer.lastName,
          birthYear: swimmer.birthYear,
          birthDate: swimmer.birthDate,
          emergency: swimmer.emergency,
          updatedAt: swimmer.updatedAt,
          updatedBy: user.id,
        })
        .where(and(inArray(swimmers.id, ids), isNull(swimmers.deletedAt)))
        .run();
    }
    // Away from the club, whatever the group: no right on the other team is needed.
    if (enrollment && input.away !== undefined)
      tx.update(swimmers)
        .set({ away: input.away, updatedAt: swimmer.updatedAt, updatedBy: user.id })
        .where(
          and(
            inArray(
              swimmers.id,
              tx
                .select({ id: enrollments.swimmerId })
                .from(enrollments)
                .where(eq(enrollments.personId, enrollment.personId)),
            ),
            isNull(swimmers.deletedAt),
          ),
        )
        .run();
    if (moved)
      audit(tx, user.id, "swimmer.move", "swimmer", id, { from: cur.groupId, to: groupId });
    if (archivedChanged) {
      audit(tx, user.id, archived ? "swimmer.archive" : "swimmer.unarchive", "swimmer", id);
    }
    if (edited)
      audit(tx, user.id, "swimmer.update", "swimmer", id, { fields: Object.keys(fields) });
    return visibleSwimmer(user, swimmer);
  });
}

// Keep a non-restorable marker for offline clients and historical attendance.
export function deleteSwimmer(db: Db, user: AuthUser, id: string, expectedUpdatedAt?: string) {
  return db.transaction(
    (tx) => {
      const current = tx.select().from(swimmers).where(eq(swimmers.id, id)).get();
      if (!current || current.deletedAt)
        throw new AppError("NOT_FOUND", "Ce nageur a déjà été supprimé ou est introuvable.");
      requireTeam(tx, user, current.groupId);
      if (user.role !== "admin" && current.createdBy !== user.id)
        throw new AppError(
          "FORBIDDEN",
          "Seuls le créateur de cette fiche et les administrateurs peuvent la supprimer.",
        );
      if (expectedUpdatedAt && current.updatedAt !== expectedUpdatedAt)
        throw new AppError(
          "CONFLICT",
          "Cette fiche a changé. Vérifie-la avant de confirmer à nouveau.",
        );
      discardSwimmer(tx, user, current);
      return { deleted: true };
    },
    { behavior: "immediate" },
  );
}

/** To the bin of the office. The caller has checked the rights. */
export function discardSwimmer(
  tx: DbLike,
  user: AuthUser,
  { id, groupId }: typeof swimmers.$inferSelect,
) {
  rememberDeletion(tx, user, "swimmer", id);
  const hasAttendance = eraseSwimmerProfile(tx, user, id, groupId);
  audit(tx, user.id, "swimmer.delete", "swimmer", id, { groupId, hasAttendance });
}

// The caller owns authorization, transaction and audit. Only surviving marks need a placeholder.
export function eraseSwimmerProfile(tx: DbLike, user: AuthUser, id: string, groupId: string) {
  const now = new Date().toISOString();
  const marks = tx
    .select({ id: attendance.sessionId })
    .from(attendance)
    .where(eq(attendance.swimmerId, id));
  tx.delete(watchContacts).where(eq(watchContacts.swimmerId, id)).run();
  tx.delete(memberFiles).where(eq(memberFiles.swimmerId, id)).run();
  tx.delete(enrollments).where(eq(enrollments.swimmerId, id)).run();
  tx.delete(trials).where(eq(trials.swimmerId, id)).run();
  // A transferred swimmer may have marks only in a previous group.
  const history = tx
    .select({ groupId: sessions.groupId })
    .from(sessions)
    .where(inArray(sessions.id, marks))
    .get();
  if (history) {
    tx.update(sessions).set({ updatedAt: now }).where(inArray(sessions.id, marks)).run();
    tx.update(attendance).set({ comment: null }).where(eq(attendance.swimmerId, id)).run();
  }
  tx.update(swimmers)
    .set({
      groupId: history?.groupId ?? groupId,
      firstName: "supprimé",
      lastName: "Nageur",
      birthDate: null,
      birthYear: null,
      notes: null,
      emergency: null,
      away: null,
      archived: true,
      deletedAt: now,
      updatedAt: now,
      updatedBy: user.id,
      createdBy: null,
    })
    .where(eq(swimmers.id, id))
    .run();

  return !!history;
}

/**
 * 30 days after a card is archived or its season closed. Never at the end date: the contacts are
 * copied to the next season's cards at closing, which can come weeks later.
 */
export function purgeEmergencyContacts(db: Db, now = new Date()) {
  const limit = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const closed = db
    .select({ id: enrollments.swimmerId })
    .from(enrollments)
    .innerJoin(seasons, eq(seasons.id, enrollments.seasonId))
    .where(
      and(
        eq(seasons.status, "closed"),
        lt(sql`coalesce(${seasons.closedAt}, ${seasons.endDate})`, limit),
      ),
    );
  return db
    .update(swimmers)
    .set({ emergency: null, updatedAt: now.toISOString() }) // the phones drop it at their next sync
    .where(
      and(
        isNotNull(swimmers.emergency),
        or(
          and(eq(swimmers.archived, true), lt(swimmers.updatedAt, limit)),
          inArray(swimmers.id, closed),
        ),
      ),
    )
    .run().changes;
}
