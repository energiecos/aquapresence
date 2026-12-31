// Swimming lanes. One stored plan; the rules that read it live in shared/lanes.ts.
import {
  lanePlan,
  laneSettings,
  laneUse,
  saveLanesInput,
  sessionLanesInput,
  uuidv7,
  venueChain,
  type LaneBoard,
  type LanePlan,
} from "@aquapresence/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import { groups, lanePlans, slots } from "../db/schema.js";
import { AppError } from "../errors.js";
import { loadSessionForWrite } from "./access.js";
import { audit } from "./audit.js";
import { listGroups } from "./groups.js";
import { parisNow } from "./sessionFactory.js";
import { readDirectory } from "./venues.js";

const EMPTY: LanePlan = { enabled: false, pools: [], groups: {}, slots: {}, sessions: {} };

/** `active` is undefined while the option is off, whatever is kept for later. */
export function readLanes(db: DbLike) {
  const row = db.select().from(lanePlans).get();
  const plan = row ? lanePlan.parse(JSON.parse(row.payload)) : EMPTY;
  return { revision: row?.revision ?? null, plan, active: plan.enabled ? plan : undefined };
}
/** Reads the plan once for a whole list of sessions. */
export function laneReader(db: DbLike) {
  const { active } = readLanes(db);
  const venues = active ? readDirectory(db).venues : [];
  return (s: Parameters<typeof laneUse>[2]) => laneUse(active, venues, s, parisNow().date);
}

function board(db: Db): LaneBoard {
  const { revision, plan } = readLanes(db);
  const { venues } = readDirectory(db);
  const active = listGroups(db).filter((g) => !g.archived);
  const rows = db
    .select({
      slot: slots,
      swimmers: sql<number>`(SELECT count(*) FROM swimmers s LEFT JOIN enrollments e ON e.swimmer_id=s.id WHERE s.group_id = ${slots.groupId} AND s.archived = 0 AND (e.swimmer_id IS NULL OR (${parisNow().date} BETWEEN e.start_date AND e.end_date AND (e.days IS NULL OR instr(e.days, ${slots.weekday})))))`,
    })
    .from(slots)
    .innerJoin(groups, eq(groups.id, slots.groupId))
    .where(and(eq(slots.active, true), eq(groups.archived, false)))
    .orderBy(slots.weekday, slots.startTime)
    .all()
    .map((r) => ({ ...r.slot, swimmers: r.swimmers }));
  // The place most slots already use comes first: it is the pool proposed on the first visit.
  const uses = new Map<string, number>();
  for (const { location } of rows) {
    const known = venueChain(venues, location).find((v) => v.kind !== "lane");
    if (known && known.kind !== "pool") continue;
    const name = known?.name ?? location?.trim();
    if (name) uses.set(name, (uses.get(name) ?? 0) + 1);
  }
  const places = [...uses].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  places.push(...venues.filter((v) => v.kind === "pool" && !uses.has(v.name)).map((v) => v.name));
  return {
    revision,
    plan: laneSettings.parse(plan),
    venues,
    places,
    groups: active,
    slots: rows,
  };
}
function write(db: DbLike, plan: LanePlan, revision: string) {
  const today = parisNow().date;
  const sessions = Object.fromEntries(
    Object.entries(plan.sessions).filter(([, s]) => s.date >= today), // never shown again
  );
  const row = { id: 1, revision, payload: JSON.stringify({ ...plan, sessions }) };
  db.insert(lanePlans).values(row).onConflictDoUpdate({ target: lanePlans.id, set: row }).run();
}

export function registerLanes(app: FastifyInstance, db: Db) {
  app.get("/lanes", async () => board(db));
  app.post("/lanes", async (req) => {
    const { revision, plan } = saveLanesInput.parse(req.body);
    db.transaction(
      (tx) => {
        const current = readLanes(tx);
        if (current.revision !== revision)
          throw new AppError(
            "CONFLICT",
            "Une autre personne a changé les lignes d’eau. Recharge la page.",
          );
        const known = (table: typeof groups | typeof slots) =>
          new Set<string>(
            tx
              .select({ id: table.id })
              .from(table)
              .all()
              .map((r) => r.id),
          );
        const keep = <T>(list: Record<string, T>, ids: Set<string>) =>
          Object.fromEntries(Object.entries(list).filter(([id]) => ids.has(id)));
        const next = uuidv7();
        write(
          tx,
          {
            ...plan,
            groups: keep(plan.groups, known(groups)),
            slots: keep(plan.slots, known(slots)),
            // A page still open on 2.35 does not know them: keep what is stored.
            slotSteps: keep(
              plan.slotSteps ?? current.plan.slotSteps ?? {},
              new Set(Object.keys(keep(plan.slots, known(slots)))),
            ),
            sessions: current.plan.sessions,
          },
          next,
        );
        audit(tx, req.user!.id, "lanes.update", "lanes", next, {
          enabled: plan.enabled,
          pools: plan.pools,
        });
      },
      { behavior: "immediate" },
    );
    return board(db);
  });
  // The revision stays: this never touches what the settings page edits.
  app.post("/lanes/session", async (req) => {
    const { sessionId, lanes, steps } = sessionLanesInput.parse(req.body);
    return db.transaction(
      (tx) => {
        const session = loadSessionForWrite(tx, sessionId);
        const { revision, plan } = readLanes(tx);
        const use = laneReader(tx)(session);
        if (!revision || !use)
          throw new AppError("CONFLICT", "Cette séance n’utilise pas de lignes d’eau.");
        const sessions = { ...plan.sessions };
        // A page still open on 2.35 does not know the changes: keep those in force.
        if (lanes) sessions[sessionId] = { date: session.date, lanes, steps: steps ?? use.steps };
        else delete sessions[sessionId];
        write(tx, { ...plan, sessions }, revision);
        audit(tx, req.user!.id, "lanes.session", "session", sessionId, { lanes, steps });
        return { laneUse: laneReader(tx)(session) };
      },
      { behavior: "immediate" },
    );
  });
}
