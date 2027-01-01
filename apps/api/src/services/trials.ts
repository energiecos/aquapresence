// Swimmers on trial: ordinary cards, so the roll call works offline as for the others, plus a row in
// `trials` until the lead coach of the group (the first of its team) and the office approve them.
import {
  addDays,
  canAccess,
  folded,
  idSchema,
  toParisDate,
  TRIAL_LIMIT,
  trialCommand,
  type Trial,
  type TrialCommand,
} from "@aquapresence/shared";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import {
  attendance,
  enrollments,
  groups,
  seasons,
  sessions,
  swimmers,
  trials,
  users,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { visibleGroups } from "./access.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { checkCapacity } from "./capacity.js";
import { validate } from "./enrollments.js";
import { parisNow } from "./sessionFactory.js";
import { copyIdentity, discardSwimmer, eraseSwimmerProfile, trialSource } from "./swimmers.js";

const live = and(eq(swimmers.archived, false), isNull(swimmers.deletedAt));

function open(tx: DbLike) {
  const names = new Map(
    tx
      .select({ id: users.id, name: users.displayName, active: users.active })
      .from(users)
      .all()
      .map((u) => [u.id, u]),
  );
  return tx
    .select({ trial: trials, card: swimmers, group: groups })
    .from(trials)
    .innerJoin(swimmers, eq(swimmers.id, trials.swimmerId))
    .innerJoin(groups, eq(groups.id, swimmers.groupId))
    .where(live)
    .orderBy(groups.priority, groups.name, swimmers.lastName, swimmers.firstName)
    .all()
    .map((row) => {
      const first = names.get(row.group.coachIds[0] ?? "");
      return { ...row, lead: first?.active ? first : undefined, names };
    });
}
type Row = ReturnType<typeof open>[number];

/** Never both at once by default: who holds the two roles approves for both. */
function rights(user: AuthUser, { trial, lead }: Row) {
  const asLead = lead?.id === user.id;
  const office = canAccess(user, "trials");
  return {
    asLead,
    office,
    approve: (asLead && !trial.leadBy) || (office && !trial.officeBy),
    refuse: asLead || office || trial.proposedBy === user.id,
  };
}

/** Presences of each swimmer on trial, and whether a decision is overdue. */
function progress(db: DbLike, rows: Row[]) {
  const presences = new Map(
    rows.length
      ? db
          .select({ id: attendance.swimmerId, n: sql<number>`count(*)` })
          .from(attendance)
          .where(
            and(
              inArray(
                attendance.swimmerId,
                rows.map((r) => r.card.id),
              ),
              inArray(attendance.status, ["present", "retard"]),
            ),
          )
          .groupBy(attendance.swimmerId)
          .all()
          .map((r) => [r.id, r.n])
      : [],
  );
  const oldest = addDays(parisNow().date, -TRIAL_LIMIT.days);
  return ({ trial, card }: Row) => {
    const n = presences.get(card.id) ?? 0;
    return {
      presences: n,
      late: n >= TRIAL_LIMIT.presences || toParisDate(trial.createdAt) <= oldest,
    };
  };
}

/** The trials this account has to approve: dashboard and device alerts, which ring again once late. */
export function awaiting(db: DbLike, user: AuthUser) {
  const rows = open(db).filter((row) => rights(user, row).approve);
  const about = progress(db, rows);
  return rows.map((row) => row.card.id + (about(row).late ? "-late" : ""));
}

function list(db: Db, user: AuthUser) {
  const visible = visibleGroups(db, user);
  const office = canAccess(user, "trials");
  const rows = open(db).filter(
    ({ trial, card }) =>
      office || !visible || visible.includes(card.groupId) || trial.proposedBy === user.id,
  );
  const active = db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(eq(groups.archived, false))
    .orderBy(groups.priority, groups.name)
    .all();
  const groupName = new Map(active.map((g) => [g.id, g.name]));
  // Every live card, once: where a trial comes from, and who else has the same name.
  const cards = rows.length
    ? db
        .select({
          id: swimmers.id,
          groupId: swimmers.groupId,
          first: swimmers.firstName,
          last: swimmers.lastName,
          trial: trials.swimmerId,
        })
        .from(swimmers)
        .leftJoin(trials, eq(trials.swimmerId, swimmers.id))
        .where(live)
        .all()
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const key = (first: string, last: string) => folded(first) + "|" + folded(last);
  const about = progress(db, rows);
  return {
    groups: active,
    trials: rows.map((row): Trial => {
      const { trial, card, group, lead, names } = row;
      const name = (id: string | null) => (id && names.get(id)?.name) || null;
      const from = trial.sourceId ? byId.get(trial.sourceId) : undefined;
      const can = rights(user, row);
      return {
        id: card.id,
        groupId: card.groupId,
        group: group.name,
        firstName: card.firstName,
        lastName: card.lastName,
        birthYear: card.birthYear,
        from: from
          ? { groupId: from.groupId, group: groupName.get(from.groupId) ?? "Groupe archivé" }
          : null,
        createdAt: trial.createdAt,
        proposedBy: name(trial.proposedBy),
        ...about(row),
        lead: lead?.name ?? null,
        leadBy: name(trial.leadBy),
        officeBy: name(trial.officeBy),
        // Two cards for one person stay two until somebody says so: names alone prove nothing.
        namesakes:
          from || !can.refuse
            ? []
            : cards
                .filter(
                  (c) =>
                    !c.trial &&
                    c.groupId !== card.groupId &&
                    groupName.has(c.groupId) &&
                    (office || !visible || visible.includes(c.groupId)) &&
                    key(c.first, c.last) === key(card.firstName, card.lastName),
                )
                .map((c) => ({ id: c.id, group: groupName.get(c.groupId)! })),
        can: { approve: can.approve, force: can.office, refuse: can.refuse },
      };
    }),
  };
}

/** The trial is over and the swimmer belongs to the group, by the same card or by their own. */
function admit(tx: DbLike, user: AuthUser, { trial, card }: Row, groupId: string) {
  const now = new Date().toISOString();
  const target = tx.select().from(groups).where(eq(groups.id, groupId)).get();
  if (!target || target.archived) throw new AppError("NOT_FOUND", "Groupe introuvable ou archivé.");
  tx.delete(trials).where(eq(trials.swimmerId, card.id)).run();
  tx.update(swimmers)
    .set({ groupId, updatedAt: now, updatedBy: user.id })
    .where(eq(swimmers.id, card.id))
    .run();

  const source =
    trial.sourceId &&
    tx
      .select({ card: swimmers, period: enrollments, season: seasons })
      .from(swimmers)
      .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
      .leftJoin(seasons, eq(seasons.id, enrollments.seasonId))
      .where(and(eq(swimmers.id, trial.sourceId), live))
      .get();
  // The former card is gone, or belongs to a past season: this one stands alone.
  // shortcut: a trial left open over the end of a season loses its link, link it again by hand if that happens.
  if (!source || source.season?.status === "closed") {
    if (groupId !== card.groupId) checkCapacity(tx, groupId);
    return;
  }
  const marks = (id: string) =>
    tx.select({ id: attendance.sessionId }).from(attendance).where(eq(attendance.swimmerId, id));

  if (source.period && source.season) {
    // Dated registrations never move: the former one ends, the new one follows for the same person.
    const { personId, seasonId, startDate, endDate } = source.period;
    const dates = (id: string) =>
      tx
        .select({
          first: sql<string | null>`min(${sessions.date})`,
          last: sql<string | null>`max(${sessions.date})`,
        })
        .from(sessions)
        .where(and(inArray(sessions.id, marks(id)), eq(sessions.seasonId, seasonId)))
        .get()!;
    const today = parisNow().date;
    const first = [today, dates(card.id).first ?? today].sort()[0]!;
    const start = first < source.season.startDate ? source.season.startDate : first;
    const last = [startDate, addDays(today, -1), dates(source.card.id).last ?? ""].sort().at(-1)!;
    const period = {
      seasonId,
      startDate: start,
      endDate: endDate < start ? source.season.endDate : endDate,
      days: null,
    };
    tx.update(enrollments)
      .set({ endDate: last < endDate ? last : endDate })
      .where(eq(enrollments.swimmerId, source.card.id))
      .run();
    tx.update(swimmers)
      .set({ updatedAt: now, updatedBy: user.id })
      .where(eq(swimmers.id, source.card.id))
      .run();
    validate(tx, card.id, groupId, period, personId);
    copyIdentity(tx, source.card, card.id);
    tx.insert(enrollments)
      .values({ swimmerId: card.id, personId, ...period })
      .run();
  } else {
    // An undated card moves, as « Déplacer » does, and takes the marks of the trial with it.
    tx.update(sessions)
      .set({ updatedAt: now })
      .where(inArray(sessions.id, marks(card.id)))
      .run();
    tx.update(attendance)
      .set({ swimmerId: source.card.id })
      .where(
        and(
          eq(attendance.swimmerId, card.id),
          notInArray(attendance.sessionId, marks(source.card.id)),
        ),
      )
      .run();
    eraseSwimmerProfile(tx, user, card.id, groupId);
    tx.update(swimmers)
      .set({
        groupId,
        notes: source.card.notes ?? card.notes,
        updatedAt: now,
        updatedBy: user.id,
      })
      .where(eq(swimmers.id, source.card.id))
      .run();
  }
  if (groupId !== card.groupId) checkCapacity(tx, groupId);
}

export function decideTrial(db: Db, user: AuthUser, id: string, input: TrialCommand) {
  return db.transaction(
    (tx) => {
      const row = open(tx).find((r) => r.card.id === id);
      if (!row) throw new AppError("NOT_FOUND", "Cet essai est déjà traité. Actualise la liste.");
      const { trial, card } = row;
      const can = rights(user, row);
      const log = (action: string, details: object = {}) =>
        audit(tx, user.id, "trial." + action, "swimmer", id, { groupId: card.groupId, ...details });
      switch (input.action) {
        case "approve": {
          if (!can.approve)
            throw new AppError(
              "FORBIDDEN",
              "La validation revient au référent du groupe et au président.",
            );
          const leadBy = can.asLead ? user.id : trial.leadBy;
          const officeBy = can.office ? user.id : trial.officeBy;
          const done = !!officeBy && (!!leadBy || !row.lead);
          if (done) admit(tx, user, row, card.groupId);
          else tx.update(trials).set({ leadBy, officeBy }).where(eq(trials.swimmerId, id)).run();
          log("approve", { asLead: can.asLead, office: can.office, done });
          return { done };
        }
        case "force": {
          if (!can.office)
            throw new AppError(
              "FORBIDDEN",
              "Seul le président ou un administrateur force un groupe.",
            );
          const from =
            trial.sourceId &&
            tx.select().from(swimmers).where(eq(swimmers.id, trial.sourceId)).get();
          if (from && from.groupId === input.groupId)
            throw new AppError(
              "CONFLICT",
              "C’est déjà son groupe. Refuse l’essai pour qu’il y reste.",
            );
          admit(tx, user, row, input.groupId);
          log("force", { to: input.groupId });
          return { done: true };
        }
        case "refuse": {
          if (!can.refuse)
            throw new AppError(
              "FORBIDDEN",
              "Cet essai se termine par son auteur, le référent ou le président.",
            );
          discardSwimmer(tx, user, card);
          log("refuse");
          return { done: true };
        }
        case "link": {
          if (!can.refuse || trial.sourceId) throw new AppError("FORBIDDEN");
          const source = trialSource(tx, user, input.sourceId, card.groupId);
          copyIdentity(tx, source, id);
          tx.update(trials).set({ sourceId: source.id }).where(eq(trials.swimmerId, id)).run();
          tx.update(swimmers)
            .set({ updatedAt: new Date().toISOString(), updatedBy: user.id })
            .where(eq(swimmers.id, id))
            .run();
          log("link", { sourceId: source.id });
          return { done: false };
        }
      }
    },
    { behavior: "immediate" },
  );
}

export function registerTrials(app: FastifyInstance) {
  const { db } = app;
  app.get("/trials", async (req) => list(db, req.user!));
  app.post("/trials/:id", async (req) =>
    decideTrial(
      db,
      req.user!,
      idSchema.parse((req.params as { id: string }).id),
      trialCommand.parse(req.body),
    ),
  );
}
