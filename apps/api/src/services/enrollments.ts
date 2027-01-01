import { checkCapacity } from "./capacity.js";
import {
  folded,
  uuidv7,
  type EnrollmentPeriod,
  type EnrollmentWrite,
  type PersonalHistory,
} from "@aquapresence/shared";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import {
  attendance,
  enrollments,
  groups,
  seasons,
  sessions,
  slots,
  swimmers,
  trials,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { visibleGroups } from "./access.js";
import type { AuthUser } from "./auth.js";
import { audit } from "./audit.js";
import { assertNotOnTrial, copyIdentity, insertSwimmer } from "./swimmers.js";

const conflict = (message = "La fiche a changé. Recharge les inscriptions avant de continuer.") =>
  new AppError("CONFLICT", message);
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);
const sameName = (a: typeof swimmers.$inferSelect, b: typeof swimmers.$inferSelect) =>
  folded(a.firstName) === folded(b.firstName) && folded(a.lastName) === folded(b.lastName);
const periodOf = (row: typeof enrollments.$inferSelect): EnrollmentPeriod => ({
  seasonId: row.seasonId,
  startDate: row.startDate,
  endDate: row.endDate,
  days: row.days,
});

// Relinking a dated record must never move a second identity, a camp or a pending recovery.
function canRelink(db: DbLike, row: typeof enrollments.$inferSelect, groupId: string) {
  const key = row.personId;
  return !db
    .select({ id: enrollments.swimmerId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.swimmerId, row.swimmerId),
        sql`(
 EXISTS(SELECT 1 FROM enrollments peer WHERE peer.person_id=${key} AND peer.swimmer_id<>${row.swimmerId})
 OR EXISTS(SELECT 1 FROM seasons s WHERE s.id=${row.seasonId} AND s.status='closed')
 OR EXISTS(SELECT 1 FROM camps c WHERE c.group_id=${groupId})
 OR EXISTS(SELECT 1 FROM trash t WHERE instr(t.contents,${key})>0)
 OR EXISTS(SELECT 1 FROM season_intakes si WHERE si.state='applied' AND instr(si.payload,${key})>0)
 )`,
      ),
    )
    .get();
}

function read(db: DbLike, id: string) {
  const member = db
    .select()
    .from(swimmers)
    .where(and(eq(swimmers.id, id), isNull(swimmers.deletedAt)))
    .get();
  if (!member) throw new AppError("NOT_FOUND");
  const current = db.select().from(enrollments).where(eq(enrollments.swimmerId, id)).get();
  return { member, current };
}

export function personalHistory(db: Db, user: AuthUser, id: string): PersonalHistory {
  const visible = visibleGroups(db, user);
  const { member, current } = read(db, id);
  if (visible && !visible.includes(member.groupId)) throw new AppError("NOT_FOUND");
  const profiles = db
    .select({ s: swimmers, group: groups.name, e: enrollments })
    .from(swimmers)
    .innerJoin(groups, eq(groups.id, swimmers.groupId))
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        current ? eq(enrollments.personId, current.personId) : eq(swimmers.id, id),
        isNull(swimmers.deletedAt),
        visible ? inArray(groups.id, visible) : undefined,
      ),
    )
    .orderBy(enrollments.startDate, groups.name)
    .all();
  const history = db
    .select({
      group: groups.name,
      season: seasons.label,
      month: sql<string>`substr(${sessions.date},1,7)`,
      present: sql<number>`sum(${attendance.status}='present')`,
      absent: sql<number>`sum(${attendance.status}='absent')`,
      late: sql<number>`sum(${attendance.status}='retard')`,
      excused: sql<number>`sum(${attendance.status}='excuse')`,
    })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .where(
      and(
        inArray(
          attendance.swimmerId,
          profiles.map((r) => r.s.id),
        ),
        eq(sessions.status, "done"),
        isNull(sessions.deletedAt),
        visible ? inArray(groups.id, visible) : undefined,
      ),
    )
    .groupBy(groups.id, seasons.id, sql`substr(${sessions.date},1,7)`)
    .orderBy(sql`substr(${sessions.date},1,7)`, groups.name)
    .all();
  const admin = user.role === "admin";
  const weekdays = new Map<string, number[]>();
  for (const { id, day } of db
    .selectDistinct({ id: slots.groupId, day: slots.weekday })
    .from(slots)
    .where(eq(slots.active, true))
    .orderBy(slots.weekday)
    .all())
    weekdays.set(id, [...(weekdays.get(id) ?? []), day]);
  const candidates = admin
    ? db
        .select({ s: swimmers, e: enrollments })
        .from(swimmers)
        .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
        .leftJoin(trials, eq(trials.swimmerId, swimmers.id))
        .where(
          and(
            isNull(swimmers.deletedAt),
            eq(swimmers.archived, false),
            ne(swimmers.id, id),
            isNull(trials.swimmerId),
          ),
        )
        .all()
        .filter(
          ({ s, e }) =>
            sameName(s, member) &&
            (!e || (e.personId !== current?.personId && canRelink(db, e, s.groupId))),
        )
        .map(({ s, e }) => ({
          period: e ? periodOf(e) : undefined,
          id: s.id,
          groupId: s.groupId,
          year: s.birthYear,
          name: s.firstName + " " + s.lastName,
          updatedAt: s.updatedAt,
        }))
    : [];
  return {
    updatedAt: member.updatedAt,
    period: current ? periodOf(current) : undefined,
    memberships: profiles.map(({ s, e, group }) => ({
      id: s.id,
      group,
      groupId: s.groupId,
      period: e ? periodOf(e) : undefined,
      archived: s.archived,
    })),
    history,
    candidates,
    seasons: admin
      ? db
          .select({
            id: seasons.id,
            label: seasons.label,
            startDate: seasons.startDate,
            endDate: seasons.endDate,
          })
          .from(seasons)
          .where(ne(seasons.status, "closed"))
          .orderBy(seasons.startDate)
          .all()
      : [],
    groups: admin
      ? db
          .select({ id: groups.id, name: groups.name })
          .from(groups)
          .where(eq(groups.archived, false))
          .orderBy(groups.priority, groups.name)
          .all()
          .map((g) => ({ ...g, days: weekdays.get(g.id) ?? [] }))
      : [],
  };
}

export function validate(
  tx: DbLike,
  id: string,
  group: string,
  period: EnrollmentPeriod,
  person: string,
) {
  const { seasonId, startDate, endDate } = period;
  const season = tx.select().from(seasons).where(eq(seasons.id, seasonId)).get();
  if (!season || season.status === "closed") throw new AppError("SEASON_CLOSED");
  if (startDate > endDate || startDate < season.startDate || endDate > season.endDate)
    throw invalid("Choisis des dates ordonnées dans la saison sélectionnée.");
  const target = tx.select().from(groups).where(eq(groups.id, group)).get();
  if (!target || target.archived) throw invalid("Ce groupe est introuvable ou archivé.");
  const duplicate = tx
    .select({ id: swimmers.id })
    .from(enrollments)
    .innerJoin(swimmers, eq(swimmers.id, enrollments.swimmerId))
    .where(
      and(
        eq(enrollments.personId, person),
        eq(swimmers.groupId, group),
        ne(swimmers.id, id),
        isNull(swimmers.deletedAt),
        sql`${enrollments.startDate} <= ${endDate} AND ${enrollments.endDate} >= ${startDate}`,
      ),
    )
    .get();
  if (duplicate)
    throw conflict("Une inscription de cette personne couvre déjà ces dates dans ce groupe.");
  const outside = tx
    .select({ id: attendance.sessionId })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .where(
      and(
        eq(attendance.swimmerId, id),
        eq(sessions.groupId, group),
        eq(sessions.seasonId, seasonId),
        sql`${sessions.date} NOT BETWEEN ${startDate} AND ${endDate}`,
      ),
    )
    .get();
  if (outside)
    throw conflict(
      "Des pointages de cette saison se trouvent hors des dates choisies. Élargis la période.",
    );
}

export function setEnrollment(db: Db, user: AuthUser, id: string, input: EnrollmentWrite) {
  if (user.role !== "admin") throw new AppError("FORBIDDEN");
  return db.transaction(
    (tx) => {
      const { member, current } = read(tx, id);
      if (member.updatedAt !== input.updatedAt || member.archived) throw conflict();
      assertNotOnTrial(tx, id);
      const personId = current?.personId ?? uuidv7();
      const { period, extra } = input;
      if (current && current.seasonId !== period.seasonId)
        throw invalid("La saison d’une inscription datée est fixe. Ajoute une autre inscription.");
      const updatedAt = new Date(
        Math.max(Date.now(), Date.parse(member.updatedAt) + 1),
      ).toISOString();
      function bind(swimmerId: string, groupId: string, dates: EnrollmentPeriod) {
        validate(tx, swimmerId, groupId, dates, personId);
        tx.insert(enrollments)
          .values({ swimmerId, personId, ...dates })
          .onConflictDoUpdate({ target: enrollments.swimmerId, set: { ...dates, personId } })
          .run();
        tx.update(swimmers)
          .set({ updatedAt, updatedBy: user.id })
          .where(eq(swimmers.id, swimmerId))
          .run();
        audit(tx, user.id, "enrollment.set", "swimmer", swimmerId, { groupId, ...dates });
      }
      if (
        current &&
        tx.select().from(seasons).where(eq(seasons.id, current.seasonId)).get()?.status === "closed"
      ) {
        if (!extra || period.startDate !== current.startDate || period.endDate !== current.endDate)
          throw new AppError("SEASON_CLOSED");
        tx.update(swimmers).set({ updatedAt, updatedBy: user.id }).where(eq(swimmers.id, id)).run();
      } else bind(id, member.groupId, period);
      if (extra) {
        let other: string;
        if (extra.existing) {
          const match = read(tx, extra.existing.id);
          assertNotOnTrial(tx, extra.existing.id);
          const s = match.member;
          if (
            s.id === id ||
            s.archived ||
            s.groupId !== extra.groupId ||
            s.updatedAt !== extra.existing.updatedAt ||
            !sameName(member, s)
          )
            throw conflict();
          if (
            (s.birthDate && member.birthDate && s.birthDate !== member.birthDate) ||
            (s.birthYear && member.birthYear && s.birthYear !== member.birthYear)
          )
            throw conflict(
              "Naissances incompatibles. Vérifie les deux fiches avant tout rapprochement.",
            );
          if (match.current) {
            const old = match.current;
            if (
              !extra.existing.keepPeriod ||
              old.personId === personId ||
              old.seasonId !== extra.period.seasonId ||
              old.startDate !== extra.period.startDate ||
              old.endDate !== extra.period.endDate ||
              !canRelink(tx, old, s.groupId)
            )
              throw conflict(
                "Cette inscription doit rester indépendante ou ses dates ont changé. Recharge le dossier.",
              );
            audit(tx, user.id, "enrollment.link", "swimmer", s.id, {
              sourceId: id,
              groupId: s.groupId,
              keptDates: true,
            });
          } else if (extra.existing.keepPeriod) throw conflict();
          other = s.id;
          const birthDate = member.birthDate ?? s.birthDate,
            birthYear = member.birthYear ?? s.birthYear,
            emergency = member.emergency ?? s.emergency,
            away = member.away ?? s.away;
          const ids = tx
            .select({ id: enrollments.swimmerId })
            .from(enrollments)
            .where(eq(enrollments.personId, personId));
          tx.update(swimmers)
            .set({ birthDate, birthYear, emergency, away, updatedAt, updatedBy: user.id })
            .where(inArray(swimmers.id, ids))
            .run();
          tx.update(swimmers)
            .set({
              birthDate,
              birthYear,
              emergency,
              away,
              firstName: member.firstName,
              lastName: member.lastName,
            })
            .where(eq(swimmers.id, other))
            .run();
        } else {
          other = uuidv7();
          validate(tx, other, extra.groupId, extra.period, personId);
          insertSwimmer(
            tx,
            user,
            {
              id: other,
              groupId: extra.groupId,
              firstName: member.firstName,
              lastName: member.lastName,
              birthYear: member.birthYear,
              birthDate: member.birthDate,
              emergency: member.emergency,
            },
            "enrollment",
          );
          copyIdentity(tx, member, other);
        }
        bind(other, extra.groupId, extra.period);
        checkCapacity(tx, extra.groupId);
      }
      checkCapacity(tx, member.groupId);
      return { saved: true };
    },
    { behavior: "immediate" },
  );
}

export function separateEnrollment(db: Db, user: AuthUser, id: string, updatedAt: string) {
  if (user.role !== "admin") throw new AppError("FORBIDDEN");
  return db.transaction(
    (tx) => {
      const { member, current } = read(tx, id);
      if (!current || member.updatedAt !== updatedAt) throw conflict();
      const others = tx
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.personId, current.personId), ne(enrollments.swimmerId, id)))
        .get();
      if (!others) throw conflict("Cette inscription est déjà indépendante.");
      const season = tx.select().from(seasons).where(eq(seasons.id, current.seasonId)).get();
      if (season?.status === "closed") throw new AppError("SEASON_CLOSED");
      tx.update(enrollments).set({ personId: uuidv7() }).where(eq(enrollments.swimmerId, id)).run();
      tx.update(swimmers)
        .set({
          updatedBy: user.id,
          updatedAt: new Date(Math.max(Date.now(), Date.parse(updatedAt) + 1)).toISOString(),
        })
        .where(eq(swimmers.id, id))
        .run();
      audit(tx, user.id, "enrollment.separate", "swimmer", id, { groupId: member.groupId });
      return { saved: true };
    },
    { behavior: "immediate" },
  );
}
