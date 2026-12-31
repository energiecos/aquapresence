import { createHash } from "node:crypto";
import {
  folded,
  uuidv7,
  intakeChoices,
  intakeCommand,
  intakeCounts,
  coachIntakeCommand,
  type CoachIntakeBoard,
  type IntakeBoard,
  type IntakeChoice,
} from "@aquapresence/shared";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import {
  admissions,
  attendance,
  capacityRules,
  enrollments,
  groups,
  seasons,
  seasonIntakes,
  sessions,
  swimmers,
  trials,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { scopedGroups } from "./access.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { checkCapacity, occupancy } from "./capacity.js";
import { insertSwimmer } from "./swimmers.js";

const conflict = (message = "La préparation a changé. Recharge la rentrée et vérifie tes choix.") =>
  new AppError("CONFLICT", message);
const read = (db: DbLike, id: string) =>
  db.select().from(seasonIntakes).where(eq(seasonIntakes.sourceId, id)).get();
const personKey = (person: string, group: string) => person + "/" + group;
function snapshot(db: DbLike) {
  const source = db.select().from(seasons).where(eq(seasons.status, "active")).get();
  if (!source) throw conflict("Aucune saison active.");
  const target = db
    .select()
    .from(seasons)
    .where(and(gt(seasons.startDate, source.endDate), eq(seasons.status, "planned")))
    .orderBy(seasons.startDate)
    .get();
  if (!target) throw conflict("Crée d’abord la saison suivante.");
  const saved = read(db, source.id);
  const ordinary = sql`NOT EXISTS(SELECT 1 FROM camps WHERE camps.group_id=${groups.id})`;
  const list = db
    .select({ id: groups.id, name: groups.name, maximum: capacityRules.maximum })
    .from(groups)
    .leftJoin(capacityRules, eq(groups.id, capacityRules.groupId))
    .where(and(eq(groups.archived, false), ordinary))
    .orderBy(groups.priority, groups.name, groups.id)
    .all()
    .map((g) => ({ ...g, reserved: occupancy(db, g.id, target.startDate, target.endDate).peak }));
  const marks = db
    .select({
      id: attendance.swimmerId,
      rate: sql<number>`round(100.0*avg(case when ${attendance.status} in ('present','retard') then 1 else 0 end),1)`,
    })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .where(
      and(
        eq(sessions.seasonId, source.id),
        eq(sessions.status, "done"),
        isNull(sessions.deletedAt),
      ),
    )
    .groupBy(attendance.swimmerId)
    .all();
  const rates = new Map(marks.map((m) => [m.id, m.rate]));
  const rows = db
    .select({ s: swimmers, p: enrollments })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(trials, eq(trials.swimmerId, swimmers.id))
    .innerJoin(groups, eq(swimmers.groupId, groups.id))
    .where(
      and(
        isNull(trials.swimmerId),
        eq(swimmers.archived, false),
        eq(groups.archived, false),
        isNull(swimmers.deletedAt),
        ordinary,
      ),
    )
    .orderBy(groups.priority, groups.name, swimmers.lastName, swimmers.firstName, swimmers.id)
    .all();
  const latest = new Map<string, (typeof rows)[number]>(),
    scheduled = new Map<string, string[]>();
  for (const row of rows) {
    const { s, p } = row;
    if (p?.seasonId === target.id)
      scheduled.set(p.personId, [...(scheduled.get(p.personId) ?? []), s.groupId]);
    if (p && p.seasonId !== source.id) continue;
    const key = personKey(p?.personId ?? s.id, s.groupId);
    if ((latest.get(key)?.p?.endDate ?? "") < (p?.endDate ?? source.endDate)) latest.set(key, row);
  }
  const profiles = new Map([...latest.values()].map((row) => [row.s.id, row]));
  const members = [...profiles.values()].map(({ s, p }) => ({
    id: s.id,
    groupId: s.groupId,
    firstName: s.firstName,
    lastName: s.lastName,
    birthYear: s.birthYear,
    legacy: !p,
    ending: !!p && p.endDate < source.endDate,
    attendance: rates.get(s.id) ?? null,
    scheduled: scheduled.get(p?.personId ?? s.id) ?? [],
  }));
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        source,
        target,
        list,
        members,
        [...profiles.values()].map(({ p, s }) => [p, s.birthDate]),
      ]),
    )
    .digest("hex");
  const old =
    saved && saved.state !== "applied" ? intakeChoices.parse(JSON.parse(saved.payload)) : [];
  const byId = new Map(old.map((c) => [c.id, c]));
  const choices: IntakeChoice[] = members.map(
    (m) =>
      byId.get(m.id) ?? {
        id: m.id,
        groupId: m.groupId,
        advice: "none",
        decision: m.ending || m.scheduled.includes(m.groupId) ? "leave" : "stay",
        newcomer: null,
      },
  );
  choices.push(...old.filter((c) => c.newcomer));
  for (const c of choices) {
    if (!c.coachAdvice) continue;
    const currentGroup = profiles.get(c.id)?.s.groupId;
    c.coachAdvice = c.coachAdvice.filter(
      (a) => a.groupId === currentGroup && saved?.targetId === target.id,
    );
    if (!c.coachAdvice.length) delete c.coachAdvice;
  }
  const board: IntakeBoard = {
    source,
    target,
    state: saved?.state ?? "new",
    revision: saved?.revision ?? null,
    digest,
    stale: !!saved && saved.digest !== digest,
    groups: list,
    members,
    choices,
  };
  return { board, profiles };
}

function verify(
  { board, profiles }: ReturnType<typeof snapshot>,
  choices: IntakeChoice[],
  final: boolean,
) {
  const remaining = new Set(profiles.keys()),
    ids = new Set<string>(),
    destinations = new Set<string>();
  const groupIds = new Set(board.groups.map((g) => g.id));
  const known = new Map(board.members.map((m) => [m.id, m]));
  const newNames = new Set<string>();
  for (const c of choices) {
    const row = profiles.get(c.id);
    if (ids.has(c.id) || !groupIds.has(c.groupId) || !!row === !!c.newcomer)
      throw conflict("Ligne ou groupe invalide. Vérifie les inscriptions.");
    ids.add(c.id);
    if (row) {
      remaining.delete(c.id);
      if (
        (c.decision === "stay" && row.s.groupId !== c.groupId) ||
        (c.decision === "move" && row.s.groupId === c.groupId)
      )
        throw conflict("Vérifie le groupe de maintien ou de progression.");
      if (c.decision === "leave") continue;
      const key = personKey(row.p?.personId ?? c.id, c.groupId);
      if (final && (destinations.has(key) || known.get(c.id)!.scheduled.includes(c.groupId)))
        throw conflict(
          "Une personne a deux inscriptions dans le même groupe. Corrige ce doublon avant validation.",
        );
      destinations.add(key);
    } else if (c.newcomer) {
      if (!["renew", "wait"].includes(c.decision))
        throw conflict("Choisis inscription ou attente pour une nouvelle fiche.");
      const key = JSON.stringify([
        folded(c.newcomer.firstName),
        folded(c.newcomer.lastName),
        c.newcomer.birthYear ?? null,
        c.groupId,
      ]);
      if (newNames.has(key))
        throw conflict("Deux nouvelles fiches identiques dans un groupe. Vérifie les homonymes.");
      newNames.add(key);
    }
  }
  if (remaining.size) throw conflict("Une décision manque.");
  if (final)
    for (const g of intakeCounts(board, choices))
      if (g.maximum !== null && g.planned > g.maximum)
        throw conflict(g.name + " dépasse sa capacité. Utilise la file d’attente.");
}

function coachView(db: DbLike, user: AuthUser, b: IntakeBoard): CoachIntakeBoard | null {
  if (b.state !== "draft" || !b.revision || b.stale) return null;
  const allowed = new Set(scopedGroups(db, user));
  const names = new Map(b.groups.map((g) => [g.id, g.name]));
  const opinions = new Map(
    b.choices.map((c) => [c.id, c.coachAdvice?.find((a) => a.coachId === user.id)]),
  );
  const members = b.members
    .filter((m) => allowed.has(m.groupId))
    .map(({ id, groupId, firstName, lastName }) => ({
      id,
      groupId,
      firstName,
      lastName,
      group: names.get(groupId)!,
      advice: opinions.get(id)?.advice ?? ("none" as const),
    }));
  return members.length ? { revision: b.revision, target: b.target.label, members } : null;
}

export function registerCoachIntake(app: FastifyInstance) {
  const path = "/intake/advice";
  const guard = { preHandler: requireAuth };
  app.get(path, guard, async (req) => {
    if (req.user!.role !== "coach") throw new AppError("FORBIDDEN", "Réservé aux entraîneurs.");
    try {
      return coachView(app.db, req.user!, snapshot(app.db).board);
    } catch (error) {
      if (error instanceof AppError && error.code === "CONFLICT") return null;
      throw error;
    }
  });
  app.post(path, guard, async (req) => {
    const user = req.user!;
    if (user.role !== "coach") throw new AppError("FORBIDDEN", "Réservé aux entraîneurs.");
    const cmd = coachIntakeCommand.parse(req.body);
    return app.db.transaction(
      (tx) => {
        const { board } = snapshot(tx);
        const view = coachView(tx, user, board);
        if (!view || view.revision !== cmd.revision) throw conflict();
        const allowed = new Map(view.members.map((m) => [m.id, m.groupId]));
        const updates = new Map(cmd.updates.map((u) => [u.id, u.advice]));
        if (updates.size !== cmd.updates.length) throw conflict("Avis en double.");
        for (const id of updates.keys())
          if (!allowed.has(id)) throw new AppError("FORBIDDEN", "Fiche hors de ton équipe.");
        for (const c of board.choices) {
          const advice = updates.get(c.id);
          if (!advice) continue;
          const list = (c.coachAdvice ?? []).filter((a) => a.coachId !== user.id);
          if (advice !== "none")
            list.push({
              coachId: user.id,
              name: user.displayName,
              groupId: allowed.get(c.id)!,
              advice,
            });
          if (list.length) c.coachAdvice = list;
          else delete c.coachAdvice;
        }
        board.revision = uuidv7();
        tx.update(seasonIntakes)
          .set({
            revision: board.revision,
            payload: JSON.stringify(board.choices),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(seasonIntakes.sourceId, board.source.id))
          .run();
        audit(tx, user.id, "intake.advice", "season", board.source.id, { count: updates.size });
        return coachView(tx, user, board);
      },
      { behavior: "immediate" },
    );
  });
}

export function registerIntake(app: FastifyInstance, db: Db) {
  app.get("/intake", async () => snapshot(db).board);
  app.post("/intake", async (req) => {
    const cmd = intakeCommand.parse(req.body);
    return db.transaction(
      (tx) => {
        const current = snapshot(tx),
          b = current.board;
        if (
          b.source.id !== cmd.sourceId ||
          cmd.digest !== b.digest ||
          cmd.revision !== b.revision ||
          b.state === "applied"
        )
          throw conflict();
        if (cmd.action !== "approve" && cmd.state !== b.state) throw conflict();
        const userId = req.user!.id;
        if (cmd.action === "discard") {
          if (!b.revision) throw conflict();
          tx.delete(seasonIntakes).where(eq(seasonIntakes.sourceId, b.source.id)).run();
        } else {
          const approve = cmd.action === "approve";
          if (approve && (!b.revision || b.stale)) throw conflict();
          if (approve && b.state === "approved") return b;
          // Only the coach endpoint can change an opinion, including for older admin clients.
          const opinions = new Map(b.choices.map((c) => [c.id, c.coachAdvice]));
          const choices =
            cmd.action === "save"
              ? cmd.choices.map((c) => ({
                  ...c,
                  coachAdvice: opinions.get(c.id),
                }))
              : b.choices;
          verify(current, choices, approve);
          const values: typeof seasonIntakes.$inferInsert = {
            sourceId: b.source.id,
            targetId: b.target.id,
            revision: approve ? b.revision! : uuidv7(),
            digest: b.digest,
            state: approve ? "approved" : "draft",
            author: userId,
            payload: JSON.stringify(choices),
            updatedAt: new Date().toISOString(),
          };
          tx.insert(seasonIntakes)
            .values(values)
            .onConflictDoUpdate({ target: seasonIntakes.sourceId, set: values })
            .run();
        }
        audit(tx, userId, "intake." + cmd.action, "season", b.source.id, { targetId: b.target.id });
        return snapshot(tx).board;
      },
      { behavior: "immediate" },
    );
  });
}

// Runs in the archive transaction. The old season is still active until every write has succeeded.
export function applyIntake(tx: DbLike, user: AuthUser, id: string) {
  const record = read(tx, id);
  if (!record || record.state === "applied") return;
  if (record.state !== "approved")
    throw conflict("Valide ou abandonne le brouillon de rentrée avant de clôturer.");
  const current = snapshot(tx),
    { board: b, profiles } = current;
  if (b.source.id !== id || b.stale || b.target.id !== record.targetId)
    throw conflict("La rentrée a changé. Vérifie et valide à nouveau le brouillon.");
  verify(current, b.choices, true);
  const now = new Date().toISOString();
  const links: Record<string, string> = {};
  const queue = tx.select().from(admissions).where(eq(admissions.converted, false)).all();
  const changed = new Set<string>();
  for (const c of b.choices) {
    const old = profiles.get(c.id);
    const personId = old?.p?.personId ?? old?.s.id;
    if (old && !old.p) {
      tx.insert(enrollments)
        .values({
          swimmerId: c.id,
          personId: c.id,
          seasonId: id,
          startDate: b.source.startDate,
          endDate: b.source.endDate,
        })
        .run();
      tx.update(swimmers)
        .set({ updatedAt: now, updatedBy: user.id })
        .where(eq(swimmers.id, c.id))
        .run();
    }
    if (c.decision === "leave") continue;
    const profile = old?.s ?? c.newcomer!;
    const { firstName, lastName } = profile,
      birthYear = profile.birthYear ?? null;
    const newId = uuidv7(),
      groupId = c.groupId;
    if (c.decision === "wait") {
      if (
        queue.some(
          (r) =>
            r.groupId === groupId &&
            folded(r.firstName) === folded(firstName) &&
            folded(r.lastName) === folded(lastName) &&
            r.birthYear === birthYear,
        )
      )
        throw conflict(
          "Une demande similaire figure déjà en attente. Vérifie la file avant de clôturer.",
        );
      const rank = queue.reduce((n, r) => (r.groupId === groupId ? Math.max(n, r.rank) : n), 0) + 1;
      const entry = tx
        .insert(admissions)
        .values({
          id: newId,
          groupId,
          firstName,
          lastName,
          birthYear,
          revision: uuidv7(),
          rank,
          createdAt: now,
        })
        .returning()
        .get();
      queue.push(entry);
      if (personId) links[newId] = personId;
      continue;
    }
    insertSwimmer(
      tx,
      user,
      {
        id: newId,
        groupId,
        firstName,
        lastName,
        birthYear,
        birthDate: old?.s.birthDate ?? null,
        emergency: old?.s.emergency,
      },
      "enrollment",
    );
    tx.insert(enrollments)
      .values({
        swimmerId: newId,
        personId: personId ?? newId,
        seasonId: b.target.id,
        startDate: b.target.startDate,
        endDate: b.target.endDate,
        days: old?.s.groupId === groupId ? old.p?.days : null,
      })
      .run();
    changed.add(groupId);
  }
  for (const groupId of changed) checkCapacity(tx, groupId);
  tx.update(seasonIntakes)
    .set({ state: "applied", payload: JSON.stringify(links), updatedAt: now })
    .where(eq(seasonIntakes.sourceId, id))
    .run();
  audit(tx, user.id, "intake.apply", "season", id, {
    targetId: b.target.id,
    count: b.choices.length,
  });
}

export function waitingIdentity(db: DbLike, id: string, groupId: string, seasonId: string) {
  for (const { payload } of db
    .select({ payload: seasonIntakes.payload })
    .from(seasonIntakes)
    .where(eq(seasonIntakes.state, "applied"))
    .all()) {
    const personId = (JSON.parse(payload) as Record<string, string>)[id];
    if (!personId) continue;
    const history = db
      .select({ s: swimmers, p: enrollments })
      .from(enrollments)
      .innerJoin(swimmers, eq(enrollments.swimmerId, swimmers.id))
      .where(and(eq(enrollments.personId, personId), isNull(swimmers.deletedAt)))
      .orderBy(enrollments.endDate)
      .all();
    if (history.some(({ p, s }) => p.seasonId === seasonId && s.groupId === groupId && !s.archived))
      throw conflict("Ce nageur a déjà une inscription dans ce groupe.");
    const profile = history.at(-1)?.s;
    if (profile) return { personId, profile };
  }
  return null;
}
