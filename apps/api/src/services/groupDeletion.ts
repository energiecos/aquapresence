import { rememberDeletion } from "./trash.js";
import { createHash } from "node:crypto";
import type { ForceGroupDeletion, GroupDeletion } from "@aquapresence/shared";
import { and, count, eq, inArray, ne } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import {
  admissions,
  capacityRules,
  attendance,
  groups,
  seasons,
  sessions,
  slots,
  swimmers,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { eraseSwimmerProfile } from "./swimmers.js";

function deletionPlan(tx: DbLike, admin: AuthUser, id: string) {
  const group = tx.select().from(groups).where(eq(groups.id, id)).get();
  if (!group) throw new AppError("NOT_FOUND", "Groupe introuvable.");
  const members = tx
    .select({
      id: swimmers.id,
      updatedAt: swimmers.updatedAt,
      archived: swimmers.archived,
      deletedAt: swimmers.deletedAt,
    })
    .from(swimmers)
    .where(eq(swimmers.groupId, id))
    .orderBy(swimmers.id)
    .all();
  const schedule = tx
    .select({ id: slots.id, updatedAt: slots.updatedAt })
    .from(slots)
    .where(eq(slots.groupId, id))
    .orderBy(slots.id)
    .all();
  const events = tx
    .select({
      id: sessions.id,
      updatedAt: sessions.updatedAt,
      seasonStatus: seasons.status,
      marks: count(attendance.swimmerId),
    })
    .from(sessions)
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .leftJoin(attendance, eq(attendance.sessionId, sessions.id))
    .where(eq(sessions.groupId, id))
    .groupBy(sessions.id)
    .orderBy(sessions.id)
    .all();

  // Transfers can leave marks in another group's sessions. Preserve those results anonymously.
  const external = tx
    .select({ id: swimmers.id, marks: count() })
    .from(swimmers)
    .innerJoin(attendance, eq(attendance.swimmerId, swimmers.id))
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .where(and(eq(swimmers.groupId, id), ne(sessions.groupId, id)))
    .groupBy(swimmers.id)
    .orderBy(swimmers.id)
    .all();
  const activeSwimmers = members.filter((m) => !m.archived).length;
  const archivedSwimmers = members.filter((m) => m.archived && !m.deletedAt).length;
  const queue = tx
    .select()
    .from(admissions)
    .where(eq(admissions.groupId, id))
    .orderBy(admissions.id)
    .all();
  const limit = tx.select().from(capacityRules).where(eq(capacityRules.groupId, id)).get();
  const preview: GroupDeletion = {
    applicants: queue.filter((q) => !q.converted).length,
    name: group.name,
    activeSwimmers,
    archivedSwimmers,
    slots: schedule.length,
    sessions: events.length,
    closedSessions: events.filter((e) => e.seasonStatus === "closed").length,
    marks: events.reduce((sum, e) => sum + e.marks, 0),
    externalMarks: external.reduce((sum, e) => sum + e.marks, 0),
    forceRequired:
      activeSwimmers + archivedSwimmers + events.length + external.length + queue.length > 0,
    confirmation: createHash("sha256")
      .update(JSON.stringify([admin.id, group, members, schedule, events, external, queue, limit]))
      .digest("hex"),
  };
  return { preview, external };
}

export function previewGroupDeletion(db: Db, admin: AuthUser, id: string) {
  return db.transaction((tx) => deletionPlan(tx, admin, id).preview);
}

export function deleteGroup(db: Db, admin: AuthUser, id: string, force?: ForceGroupDeletion) {
  return db.transaction(
    (tx) => {
      const { preview, external } = deletionPlan(tx, admin, id);
      const { confirmation, forceRequired, ...summary } = preview;
      if (forceRequired && !force)
        throw new AppError(
          "CONFLICT",
          "Ce groupe contient des données. Vérifie le récapitulatif avant de forcer la suppression.",
        );
      if (force && (force.name !== preview.name || force.confirmation !== confirmation))
        throw new AppError(
          "CONFLICT",
          "Le groupe ou son contenu a changé. Ferme cette fenêtre et vérifie à nouveau le récapitulatif.",
        );
      rememberDeletion(tx, admin, "group", id);
      const groupSessions = tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.groupId, id));
      tx.delete(attendance).where(inArray(attendance.sessionId, groupSessions)).run();
      for (const member of external) eraseSwimmerProfile(tx, admin, member.id, id);
      tx.delete(sessions).where(eq(sessions.groupId, id)).run();
      tx.delete(swimmers).where(eq(swimmers.groupId, id)).run();
      tx.delete(slots).where(eq(slots.groupId, id)).run();
      tx.delete(groups).where(eq(groups.id, id)).run();
      audit(tx, admin.id, force ? "group.force-delete" : "group.delete", "group", id, summary);
      return { deleted: true };
    },
    { behavior: "immediate" },
  );
}
