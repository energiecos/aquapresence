import {
  folded,
  attendanceSchema,
  campSchema,
  candidateSchema,
  enrollmentPeriod,
  groupSchema,
  idSchema,
  limitRule,
  sessionSchema,
  slotSchema,
  swimmerSchema,
  uuidv7,
  watchContact,
  type TrashList,
} from "@aquapresence/shared";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import {
  admissions,
  attendance,
  camps,
  capacityRules,
  coachAbsences,
  communications,
  enrollments,
  groups,
  memberFiles,
  planMembers,
  publications,
  sessions,
  slots,
  substitutions,
  swimmers,
  trash,
  trashPolicy,
  users,
  watchContacts,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { COOKIE } from "../plugins/auth.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { assertFreshAdmin } from "./auth.js";
import { checkCapacity } from "./capacity.js";

export const trashSnapshot = z.object({
  group: groupSchema.optional(),
  queue: z.array(candidateSchema).default([]),
  limit: limitRule.optional(),
  contacts: z.array(watchContact).default([]),
  files: z
    .array(
      z.object({
        swimmerId: idSchema,
        seasonId: idSchema,
        licence: z.boolean(),
        fee: z.boolean(),
        consent: z.boolean(),
      }),
    )
    .default([]),
  camp: campSchema.optional(),
  members: z.array(swimmerSchema.omit({ period: true, birthDatePrivate: true })),
  registrations: z.array(enrollmentPeriod.extend({ swimmerId: idSchema, personId: idSchema })),
  weekly: z.array(slotSchema),
  events: z.array(sessionSchema.extend({ facilityClosed: z.boolean() })),
  marks: z.array(attendanceSchema),
  links: z.array(
    z.object({
      id: idSchema,
      groupId: idSchema.nullable(),
      sessionId: idSchema.nullable(),
      updatedAt: z.string(),
    }),
  ),
  plans: z.array(z.object({ sessionId: idSchema, publicationId: idSchema, snapshot: z.string() })),
  requests: z.array(
    z.object({
      id: idSchema,
      absenceId: idSchema,
      sessionId: idSchema,
      candidateId: idSchema.nullable(),
      state: z.enum(["open", "pending", "accepted", "cancelled"]),
      declined: z.array(idSchema),
    }),
  ),
});
const retention = (tx: DbLike) => tx.select().from(trashPolicy).get()?.days ?? 30;
const conflict = (message: string) => new AppError("CONFLICT", message);

// The recovery copy is committed or rolled back with the original operation.
// Reads of the bin never return the payload, even to administrators.
export function rememberDeletion(
  tx: DbLike,
  user: AuthUser,
  kind: "group" | "swimmer",
  targetId: string,
) {
  const whole = kind === "group";
  const group = whole ? tx.select().from(groups).where(eq(groups.id, targetId)).get() : undefined;
  const filter = whole ? eq(swimmers.groupId, targetId) : eq(swimmers.id, targetId);
  const memberIds = tx.select({ id: swimmers.id }).from(swimmers).where(filter);
  const eventIds = tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.groupId, targetId));
  const members = tx.select().from(swimmers).where(filter).all();
  const copy = trashSnapshot.parse({
    group,
    camp: whole ? tx.select().from(camps).where(eq(camps.groupId, targetId)).get() : undefined,
    contacts: tx
      .select()
      .from(watchContacts)
      .where(inArray(watchContacts.swimmerId, memberIds))
      .all(),
    files: tx.select().from(memberFiles).where(inArray(memberFiles.swimmerId, memberIds)).all(),
    queue: whole ? tx.select().from(admissions).where(eq(admissions.groupId, targetId)).all() : [],
    limit: whole
      ? tx.select().from(capacityRules).where(eq(capacityRules.groupId, targetId)).get()
      : undefined,
    members,
    registrations: tx
      .select()
      .from(enrollments)
      .where(inArray(enrollments.swimmerId, memberIds))
      .all(),
    weekly: whole ? tx.select().from(slots).where(eq(slots.groupId, targetId)).all() : [],
    events: whole ? tx.select().from(sessions).where(eq(sessions.groupId, targetId)).all() : [],
    marks: tx
      .select()
      .from(attendance)
      .where(
        or(
          inArray(attendance.swimmerId, memberIds),
          whole ? inArray(attendance.sessionId, eventIds) : undefined,
        ),
      )
      .all(),
    links: whole
      ? tx
          .select({
            id: communications.id,
            groupId: communications.groupId,
            sessionId: communications.sessionId,
            updatedAt: communications.updatedAt,
          })
          .from(communications)
          .where(
            or(eq(communications.groupId, targetId), inArray(communications.sessionId, eventIds)),
          )
          .all()
      : [],
    plans: whole
      ? tx.select().from(planMembers).where(inArray(planMembers.sessionId, eventIds)).all()
      : [],
    requests: whole
      ? tx.select().from(substitutions).where(inArray(substitutions.sessionId, eventIds)).all()
      : [],
  });
  const first = members[0],
    now = new Date();
  const label = group?.name ?? first!.firstName + " " + first!.lastName;
  const summary = whole
    ? [
        members.length + " fiches",
        copy.queue.filter((c) => !c.converted).length + " demandes",
        copy.weekly.length + " créneaux",
        copy.events.length + " séances",
        copy.marks.length + " pointages",
        copy.links.length + " messages",
        copy.requests.length + " remplacements",
      ].join(" · ")
    : [
        tx.select().from(groups).where(eq(groups.id, first!.groupId)).get()?.name,
        copy.marks.length + " pointages",
      ].join(" · ");
  const id = uuidv7();
  tx.insert(trash)
    .values({
      id,
      kind,
      targetId,
      label,
      author: user.displayName,
      summary,
      createdAt: now.toISOString(),
      purgeAfter: new Date(now.getTime() + retention(tx) * 86400000).toISOString(),
      contents: JSON.stringify(copy),
    })
    .run();
  audit(tx, user.id, "trash.add", kind, targetId, { entry: id });
}

function restore(tx: DbLike, entry: typeof trash.$inferSelect) {
  const copy = trashSnapshot.parse(JSON.parse(entry.contents));
  const now = new Date().toISOString();
  const group = copy.group;
  if (group) {
    if (group.id !== entry.targetId || entry.kind !== "group")
      throw conflict("Copie de groupe incompatible.");
    const exists = tx
      .select()
      .from(groups)
      .all()
      .some((g) => g.id === group.id || folded(g.name) === folded(group.name));
    if (exists) throw conflict("Un groupe de ce nom existe déjà. Renomme-le avant de restaurer.");
    const active = new Set(
      tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.active, true))
        .all()
        .map((u) => u.id),
    );
    if (group.coachIds?.some((id) => !active.has(id)))
      throw conflict("Un coach de l’équipe est inactif. Vérifie ses droits avant la restauration.");
    tx.insert(groups)
      .values({ ...group, updatedAt: now })
      .run();
    for (const slot of copy.weekly)
      tx.insert(slots)
        .values({ ...slot, updatedAt: now })
        .run();
  } else if (
    entry.kind !== "swimmer" ||
    copy.members.length !== 1 ||
    copy.members[0]?.id !== entry.targetId
  )
    throw conflict("Copie de fiche incompatible.");
  const dated = new Map(copy.registrations.map((r) => [r.swimmerId, r]));
  for (const member of copy.members) {
    const previous = tx.select().from(swimmers).where(eq(swimmers.id, member.id)).get();
    if (previous && !previous.deletedAt)
      throw conflict("Une fiche active utilise déjà cet identifiant.");
    if (!group) {
      if (!tx.select().from(groups).where(eq(groups.id, member.groupId)).get())
        throw conflict("Restaure d’abord le groupe de cette fiche.");
      if (!previous) throw conflict("La fiche d’origine n’est plus disponible.");
      const same = tx
        .select()
        .from(swimmers)
        .where(and(eq(swimmers.groupId, member.groupId), isNull(swimmers.deletedAt)))
        .all()
        .some(
          (s) =>
            folded(s.firstName) === folded(member.firstName) &&
            folded(s.lastName) === folded(member.lastName) &&
            (!s.birthYear || !member.birthYear || s.birthYear === member.birthYear),
        );
      if (same && !dated.has(member.id))
        throw conflict("Une fiche de même nom existe déjà dans le groupe. Vérifie les homonymes.");
    }
    const row = { ...member, updatedAt: now };
    if (previous) tx.update(swimmers).set(row).where(eq(swimmers.id, member.id)).run();
    else tx.insert(swimmers).values(row).run();
  }
  for (const period of copy.registrations) {
    const member = copy.members.find((s) => s.id === period.swimmerId)!;
    const peers = tx
      .select({ s: swimmers, p: enrollments })
      .from(enrollments)
      .innerJoin(swimmers, eq(swimmers.id, enrollments.swimmerId))
      .where(eq(enrollments.personId, period.personId))
      .all();
    if (
      peers.some(
        ({ s, p }) =>
          s.groupId === member.groupId &&
          p.startDate <= period.endDate &&
          p.endDate >= period.startDate,
      )
    )
      throw conflict("Une inscription de la même personne couvre déjà cette période.");
    if (
      peers.some(
        ({ s }) =>
          s.birthDate !== member.birthDate ||
          s.birthYear !== member.birthYear ||
          s.firstName !== member.firstName ||
          s.lastName !== member.lastName,
      )
    )
      throw conflict(
        "L’identité liée a changé dans un autre groupe. Vérifie la fiche avant de restaurer.",
      );
    tx.insert(enrollments).values(period).run();
  }
  for (const entry of copy.contacts)
    tx.insert(watchContacts)
      .values({ ...entry, revision: uuidv7() })
      .run();
  for (const file of copy.files) tx.insert(memberFiles).values(file).run();
  if (copy.camp) tx.insert(camps).values(copy.camp).run();
  if (copy.limit) tx.insert(capacityRules).values(copy.limit).run();
  for (const entry of copy.queue)
    tx.insert(admissions)
      .values({ ...entry, revision: uuidv7() })
      .run();
  const restoredEvents = new Set(copy.events.map((s) => s.id));
  for (const event of copy.events)
    tx.insert(sessions)
      .values({ ...event, updatedAt: now })
      .run();
  for (const mark of copy.marks) {
    if (restoredEvents.has(mark.sessionId)) {
      const target = tx
        .select({ removed: swimmers.deletedAt })
        .from(swimmers)
        .where(eq(swimmers.id, mark.swimmerId))
        .get();
      if (!target)
        throw conflict(
          "Une autre fiche nécessaire à cette séance manque. Restaure son groupe avant de continuer.",
        );
      tx.insert(attendance)
        .values({ ...mark, comment: target.removed ? null : mark.comment })
        .run();
    } else {
      const result = tx
        .update(attendance)
        .set({ comment: mark.comment })
        .where(
          and(
            eq(attendance.sessionId, mark.sessionId),
            eq(attendance.swimmerId, mark.swimmerId),
            eq(attendance.updatedAt, mark.updatedAt),
            eq(attendance.status, mark.status),
            isNull(attendance.comment),
          ),
        )
        .run();
      if (result.changes !== 1)
        throw conflict(
          "Un pointage associé a changé ou sa séance manque. Vérifie les dépendances.",
        );
      tx.update(sessions).set({ updatedAt: now }).where(eq(sessions.id, mark.sessionId)).run();
    }
  }
  for (const id of new Set(copy.members.map((s) => s.groupId))) checkCapacity(tx, id);
  for (const link of copy.links) {
    const result = tx
      .update(communications)
      .set({ groupId: link.groupId, sessionId: link.sessionId })
      .where(and(eq(communications.id, link.id), eq(communications.updatedAt, link.updatedAt)))
      .run();
    if (result.changes !== 1)
      throw conflict("Un message lié a changé. Vérifie la communication avant de restaurer.");
  }
  for (const plan of copy.plans) {
    const publication = tx
      .select()
      .from(publications)
      .where(eq(publications.id, plan.publicationId))
      .get();
    if (!publication || publication.withdrawnAt)
      throw conflict("Une publication liée a été retirée. Restauration indisponible.");
    tx.insert(planMembers).values(plan).run();
  }
  for (const request of copy.requests) {
    const absence = tx
      .select()
      .from(coachAbsences)
      .where(eq(coachAbsences.id, request.absenceId))
      .get();
    if (!absence) throw conflict("Une absence liée est introuvable.");
    tx.insert(substitutions)
      .values({
        ...request,
        state: absence.cancelled && request.state !== "accepted" ? "cancelled" : request.state,
      })
      .run();
  }
}

export function registerTrash(app: FastifyInstance, db: Db) {
  app.get("/trash", async (_req, reply): Promise<TrashList> => {
    reply.header("Cache-Control", "no-store");
    const items = db
      .select({
        id: trash.id,
        kind: trash.kind,
        label: trash.label,
        author: trash.author,
        createdAt: trash.createdAt,
        purgeAfter: trash.purgeAfter,
        summary: trash.summary,
      })
      .from(trash)
      .orderBy(desc(trash.createdAt))
      .all();
    return {
      items,
      automatic: (process.env.AUTO_PURGE_TRASH ?? "true") === "true",
      days: retention(db),
      now: new Date().toISOString(),
    };
  });
  app.post("/trash/delay", async (req) => {
    const { days, previous } = z
      .object({ days: z.int().min(1).max(365), previous: z.int() })
      .parse(req.body);
    return db.transaction((tx) => {
      assertFreshAdmin(tx, req.cookies[COOKIE]!, req.user!);
      if (previous !== retention(tx)) throw conflict("Le délai a changé. Actualise la corbeille.");
      tx.insert(trashPolicy)
        .values({ id: 1, days })
        .onConflictDoUpdate({ target: trashPolicy.id, set: { days } })
        .run();
      audit(tx, req.user!.id, "trash.delay", "settings", "trash", { previous, days });
      return { days };
    });
  });
  app.post("/trash/:id", async (req) => {
    const { id } = z.object({ id: idSchema }).parse(req.params);
    const input = z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("restore") }),
        z.object({ action: z.literal("purge"), confirm: z.literal("PURGER") }),
      ])
      .parse(req.body);
    try {
      return db.transaction(
        (tx) => {
          if (input.action === "purge") assertFreshAdmin(tx, req.cookies[COOKIE]!, req.user!);
          const entry = tx.select().from(trash).where(eq(trash.id, id)).get();
          if (!entry) throw conflict("Cette opération a déjà été effectuée.");
          if (input.action === "restore") restore(tx, entry);
          else if (entry.purgeAfter > new Date().toISOString())
            throw conflict("Le délai minimal de conservation n’est pas atteint.");
          if (input.action === "purge" && entry.kind === "group") {
            const saved = trashSnapshot.parse(JSON.parse(entry.contents));
            const dependents = new Set(saved.members.map((m) => m.id));
            const recoverable = tx
              .select({ target: trash.targetId })
              .from(trash)
              .where(eq(trash.kind, "swimmer"))
              .all();
            if (recoverable.some((d) => dependents.has(d.target)))
              throw conflict(
                "Ce groupe contient une autre fiche en corbeille. Restaure le groupe ou règle d’abord la fiche.",
              );
          }
          tx.delete(trash).where(eq(trash.id, id)).run();
          audit(tx, req.user!.id, "trash." + input.action, entry.kind, entry.targetId, {
            entry: id,
          });
          return { done: true };
        },
        { behavior: "immediate" },
      );
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (e instanceof Error && "code" in e && String(e.code).startsWith("SQLITE_CONSTRAINT"))
        throw conflict("Conflit de données. Aucune modification enregistrée.");
      throw e;
    }
  });
}

export function purgeExpiredTrash(db: Db, now = new Date()) {
  if ((process.env.AUTO_PURGE_TRASH ?? "true") !== "true") return 0;
  return db.transaction(
    (tx) => {
      const cutoff = now.toISOString();
      const entries = tx.select().from(trash).all();
      const protectedMembers = new Set(
        entries.filter((e) => e.kind === "swimmer" && e.purgeAfter > cutoff).map((e) => e.targetId),
      );
      let count = 0;
      for (const entry of entries) {
        if (!Number.isFinite(Date.parse(entry.purgeAfter)) || entry.purgeAfter > cutoff) continue;
        if (
          entry.kind === "group" &&
          trashSnapshot
            .parse(JSON.parse(entry.contents))
            .members.some((m) => protectedMembers.has(m.id))
        )
          continue;
        tx.delete(trash).where(eq(trash.id, entry.id)).run();
        count++;
      }
      if (count)
        db.$client
          .prepare(
            "INSERT INTO maintenance_log(id,created_at,operator,action,count,cutoff) VALUES(?,?,'server','trash.purge',?,?)",
          )
          .run(uuidv7(), cutoff, count, cutoff);
      return count;
    },
    { behavior: "immediate" },
  );
}
