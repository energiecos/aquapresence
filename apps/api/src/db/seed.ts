// Demo data: 1 admin, 4 coaches, 6 groups, 60 swimmers, weekly slots, 8 weeks of sessions around `today`.
import { pathToFileURL } from "node:url";
import { hashSync } from "@node-rs/argon2";
import {
  addDays,
  parisToUtcIso,
  seasonOf,
  toParisDate,
  uuidv7,
  weekRange,
  type AttendanceStatus,
} from "@aquapresence/shared";
import { migrateDb, openDb, type Db } from "./index.js";
import * as t from "./schema.js";
import { DEMO_PASSWORD } from "../services/auth.js";

export { DEMO_PASSWORD };
const PASSWORD_HASH = hashSync(DEMO_PASSWORD); // one hash shared by every demo account

const FIRST =
  "Léa Hugo Emma Louis Chloé Lucas Inès Nathan Jade Tom Manon Enzo Zoé Noah Lina Ethan Clara Théo Anaïs Maël".split(
    " ",
  );
const LAST =
  "Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Moreau Simon Laurent Lefebvre Michel Garcia David Bertrand Roux Vincent Fournier".split(
    " ",
  );

const GROUPS = [
  { name: "Débutants A", color: "#0ea5e9", born: [2016, 2018] },
  { name: "Débutants B", color: "#14b8a6", born: [2015, 2017] },
  { name: "Perfectionnement", color: "#22c55e", born: [2012, 2014] },
  { name: "Compétition Jeunes", color: "#f59e0b", born: [2010, 2012] },
  { name: "Compétition Seniors", color: "#ef4444", born: [2005, 2009] },
  { name: "Adultes loisir", color: "#8b5cf6", born: [1975, 1998] },
] as const;

// [group index, weekday, start, end, default coach index (0-3) or null, locked]
const SLOTS = [
  [0, 1, "17:30", "18:30", 0, false],
  [0, 3, "17:30", "18:30", 0, false],
  [1, 2, "17:30", "18:30", 1, false],
  [1, 6, "10:00", "11:00", null, false],
  [2, 3, "18:30", "19:30", 3, false],
  [2, 5, "18:00", "19:00", null, false],
  [3, 2, "18:30", "20:00", 1, true],
  [3, 6, "08:00", "09:30", null, false],
  [4, 4, "19:30", "21:00", 2, true],
  [5, 1, "20:00", "21:00", null, false],
  [5, 4, "12:15", "13:15", 3, false],
] as const;

const COACHES = [
  ["camille", "Camille Roche"],
  ["julien", "Julien Marais"],
  ["sophie", "Sophie Girard"],
  ["marc", "Marc Lambert"],
] as const;

const ATTENDANCE_WEIGHTS: [AttendanceStatus, number][] = [
  ["present", 0.8],
  ["absent", 0.08],
  ["excuse", 0.07],
  ["retard", 0.05],
];

const WEEKS = 8;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function assertDemoAllowed() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Données de démonstration interdites en production.");
  }
}

/** Inserts the demo dataset. `today` = "YYYY-MM-DD"; the 8 weeks end with its week, clipped to the season. */
export function seedDb(db: Db, today = toParisDate(new Date().toISOString())): void {
  assertDemoAllowed();
  const rnd = mulberry32(2026);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
  const nowIso = new Date().toISOString();
  const id = () => uuidv7();

  const season = seasonOf(today < "2026-09-01" ? "2026-09-01" : today);
  const seasonId = id();

  db.transaction((tx) => {
    const admin = {
      id: id(),
      username: "admin",
      displayName: "Administrateur",
      role: "admin" as const,
    };
    const coaches = COACHES.map(([username, displayName]) => ({
      id: id(),
      username,
      displayName,
      role: "coach" as const,
    }));
    tx.insert(t.users)
      .values(
        [admin, ...coaches].map((u) => ({
          ...u,
          passwordHash: PASSWORD_HASH,
          mustChangePassword: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
      )
      .run();
    tx.insert(t.seasons)
      .values({
        id: seasonId,
        label: season.label,
        startDate: season.from,
        endDate: season.to,
        status: "active",
      })
      .run();

    const groups = GROUPS.map((g, i) => {
      const primary = SLOTS.find(([gi, , , , ci]) => gi === i && ci !== null)?.[4] ?? 0;
      return {
        id: id(),
        ...g,
        coachIds: [coaches[primary]!.id, coaches[(primary + 1) % coaches.length]!.id],
      };
    });
    tx.insert(t.groups)
      .values(
        groups.map((g) => ({
          id: g.id,
          name: g.name,
          coachIds: g.coachIds,
          color: g.color,
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
      )
      .run();

    // 60 swimmers = 10 per group
    const swimmers = groups.flatMap((g, gi) =>
      Array.from({ length: 10 }, (_, k) => {
        const i = gi * 10 + k;
        const [lo, hi] = g.born;
        return {
          id: id(),
          groupId: g.id,
          createdBy: admin.id,
          firstName: FIRST[i % 20]!,
          lastName: LAST[(i * 3 + Math.floor(i / 20)) % 20]!,
          birthYear: lo + Math.floor(rnd() * (hi - lo + 1)),
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedBy: admin.id,
        };
      }),
    );
    tx.insert(t.swimmers).values(swimmers).run();

    const slots = SLOTS.map(([gi, weekday, startTime, endTime, ci, coachLocked]) => ({
      id: id(),
      groupId: groups[gi]!.id,
      weekday,
      startTime,
      endTime,
      location: "Piscine municipale",
      defaultCoachId: ci === null ? null : coaches[ci]!.id,
      coachLocked,
      updatedAt: nowIso,
    }));
    tx.insert(t.slots).values(slots).run();

    // Sessions (created on demand in prod; here a fixed window)
    const firstMonday = addDays(
      weekRange(today < season.from ? season.from : today).from,
      -7 * (WEEKS - 1),
    );
    const sessions: (typeof t.sessions.$inferInsert)[] = [];
    const attendance: (typeof t.attendance.$inferInsert)[] = [];
    const audit: (typeof t.auditLog.$inferInsert)[] = [];
    const log = (userId: string, action: string, sessionId: string, payload: object, at: string) =>
      audit.push({
        id: id(),
        userId,
        action,
        entity: "session",
        entityId: sessionId,
        payloadJson: JSON.stringify(payload),
        createdAt: at,
      });

    for (let w = 0; w < WEEKS; w++) {
      for (const slot of slots) {
        const date = addDays(firstMonday, w * 7 + slot.weekday - 1);
        if (date < season.from || date > season.to) continue;
        const past = date < today;
        const at = parisToUtcIso(date, slot.startTime);
        const s = {
          id: id(),
          groupId: slot.groupId,
          seasonId,
          slotId: slot.id,
          date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          location: slot.location,
          coachId: slot.defaultCoachId,
          coachLocked: slot.coachLocked,
          coachAssignedAt: null as string | null,
          coachAssignedBy: null as string | null,
          status: "planned" as "planned" | "done" | "cancelled",
          createdBy: admin.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const other = () => pick(coaches.filter((c) => c.id !== s.coachId));
        const r = rnd();
        if (s.coachLocked) {
          if (r < 0.15) {
            // admin imposes a replacement on this occurrence
            const from = s.coachId;
            s.coachId = other().id;
            s.coachAssignedBy = admin.id;
            s.coachAssignedAt = at;
            log(admin.id, "session.assign", s.id, { from, to: s.coachId, locked: true }, at);
          }
        } else if (s.coachId === null) {
          if (past ? r < 0.8 : r < 0.5) {
            // claimed by a coach; the rest stays free
            s.coachId = pick(coaches).id;
            s.coachAssignedBy = s.coachId;
            s.coachAssignedAt = at;
            log(s.coachId, "session.claim", s.id, { to: s.coachId }, at);
          }
        } else if (r < 0.15) {
          // a colleague takes over
          const from = s.coachId;
          s.coachId = other().id;
          s.coachAssignedBy = s.coachId;
          s.coachAssignedAt = at;
          log(s.coachId, "session.takeover", s.id, { from, to: s.coachId }, at);
        } else if (r > 0.96) {
          s.status = "cancelled";
        }

        if (past && s.coachId && s.status !== "cancelled") {
          s.status = "done";
          const end = parisToUtcIso(date, slot.endTime);
          for (const sw of swimmers.filter((x) => x.groupId === slot.groupId)) {
            let x = rnd();
            const [status] =
              ATTENDANCE_WEIGHTS.find(([, p]) => (x -= p) < 0) ?? ATTENDANCE_WEIGHTS[0]!;
            attendance.push({
              sessionId: s.id,
              swimmerId: sw.id,
              status,
              updatedAt: end,
              updatedBy: s.coachId,
            });
          }
        }
        sessions.push(s);
      }
    }
    tx.insert(t.sessions).values(sessions).run();
    tx.insert(t.attendance).values(attendance).run();
    if (audit.length) tx.insert(t.auditLog).values(audit).run();
  });
}

// CLI: `pnpm --filter api db:seed` — refuses to touch a database that already has users.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assertDemoAllowed();
  const db = openDb();
  migrateDb(db);
  if (db.select().from(t.users).limit(1).all().length) {
    console.error("Database already contains data: seed aborted.");
    process.exit(1);
  }
  seedDb(db);
  console.log("Demo data inserted.");
}
