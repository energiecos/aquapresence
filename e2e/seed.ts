// Deterministic e2e database: the demo seed (accounts camille / julien…) + two groups whose session is free today.
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { addDays, toParisDate, uuidv7 } from "../packages/shared/src/index.js";
import { migrateDb, openDb } from "../apps/api/src/db/index.js";
import * as t from "../apps/api/src/db/schema.js";
import { DEMO_PASSWORD, seedDb } from "../apps/api/src/db/seed.js";
import { hashPassword } from "../apps/api/src/services/auth.js";

const path = process.env.DATABASE_PATH!;
if (!path || !/[\\/]e2e[\\/]\.data[\\/]e2e\.db$/.test(path))
  throw new Error("Expected a disposable e2e database");
for (const ext of ["", "-wal", "-shm"]) rmSync(path + ext, { force: true });
// Kept next to the database, a schedule saved by the previous run would leave nothing to change.
rmSync(join(dirname(path), "backup-schedule.json"), { force: true });
const db = openDb(path);
migrateDb(db);
const today = toParisDate(new Date().toISOString());
seedDb(db, today);

const ts = new Date().toISOString();
const admin = db
  .select()
  .from(t.users)
  .all()
  .find((u) => u.role === "admin")!;
const season = db.select().from(t.seasons).get()!;
const julien = db
  .select()
  .from(t.users)
  .all()
  .find((u) => u.username === "julien")!;
const camille = db
  .select()
  .from(t.users)
  .all()
  .find((u) => u.username === "camille")!;
// one set per device project: a session can only be taken once
const PROJECTS = ["iphone-14", "pixel-7"];
type Seeded = [
  name: string,
  swimmers: number,
  coach?: { id: string; locked: boolean },
  team?: string[],
];
// Reported lost by its owner in coach.spec.ts: every session of the account is revoked there.
const passwordHash = await hashPassword(DEMO_PASSWORD);
const lostId = new Map(PROJECTS.map((p) => [p, uuidv7()]));
for (const [p, id] of lostId)
  db.insert(t.users)
    .values({
      id,
      username: `perdu-${p}`,
      displayName: `Perdu ${p}`,
      passwordHash,
      role: "coach",
      mustChangePassword: false,
      active: true,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
const groups = PROJECTS.flatMap((p): Seeded[] => [
  [`E2E Appel ${p}`, 25],
  [`E2E Brouillon ${p}`, 3],
  [`E2E Conflit ${p}`, 4],
  [`E2E Online ${p}`, 6],
  [`E2E Reprise ${p}`, 3, { id: julien.id, locked: false }],
  [`E2E Verrou ${p}`, 3, { id: julien.id, locked: true }],
  [`E2E Perdu ${p}`, 3, undefined, [lostId.get(p)!]],
  [`E2E Retrait ${p}`, 2],
  [`E2E Bassin ${p}`, 3],
  [`E2E Cahier ${p}`, 3],
  [`E2E Urgence ${p}`, 2],
  [`E2E Essai ${p}`, 2],
  [`E2E Annonce ${p}`, 3],
]);
groups.push(
  ["E2E Retrait desktop", 2],
  ["E2E Bassin desktop", 3],
  ["E2E Lignes desktop", 3],
  ["E2E Voisin desktop", 2],
);
for (const [name, n, coach, team] of groups) {
  const groupId = uuidv7();
  db.insert(t.groups)
    .values({
      id: groupId,
      name,
      coachIds: team ?? [julien.id, camille.id],
      color: "#0ea5e9",
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  db.insert(t.swimmers)
    .values(
      Array.from({ length: n }, (_, i) => ({
        id: uuidv7(),
        groupId,
        firstName: "Nageur",
        lastName: `E2E${String(i + 1).padStart(2, "0")}`,
        createdAt: ts,
        updatedAt: ts,
        updatedBy: admin.id,
      })),
    )
    .run();
  db.insert(t.sessions)
    .values({
      id: uuidv7(),
      groupId,
      seasonId: season.id,
      date: today,
      startTime: "00:00",
      endTime: "23:59",
      coachId: coach?.id ?? null,
      coachLocked: coach?.locked ?? false,
      coachAssignedAt: coach ? ts : null,
      coachAssignedBy: coach ? admin.id : null,
      createdBy: admin.id,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
}

// Nageur E2E01 missed the last three calls, and yesterday's call was forgotten.
for (const g of db
  .select()
  .from(t.groups)
  .all()
  .filter((g) => g.name.startsWith("E2E Bassin"))) {
  const members = db
    .select()
    .from(t.swimmers)
    .all()
    .filter((s) => s.groupId === g.id);
  for (const days of [4, 3, 2, 1]) {
    const id = uuidv7();
    db.insert(t.sessions)
      .values({
        id,
        groupId: g.id,
        seasonId: season.id,
        date: addDays(today, -days),
        startTime: "10:00",
        endTime: "11:00",
        coachId: camille.id,
        status: days > 1 ? "done" : "planned",
        createdBy: admin.id,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    if (days > 1)
      db.insert(t.attendance)
        .values(
          members.map((s) => ({
            sessionId: id,
            swimmerId: s.id,
            status: s.lastName === "E2E01" ? ("absent" as const) : ("present" as const),
            updatedAt: ts,
            updatedBy: camille.id,
          })),
        )
        .run();
  }
}

// Reads the whole club, trains nobody.
const presidentId = uuidv7();
db.insert(t.users)
  .values({
    id: presidentId,
    username: "president",
    displayName: "Paule Renard",
    passwordHash,
    role: "coach",
    mustChangePassword: false,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  })
  .run();
db.insert(t.userDelegations)
  .values({
    userId: presidentId,
    grants: {
      staffProfile: "president",
      permissions: ["club", "planning", "sessions", "roster"],
      grantGroups: null,
    },
  })
  .run();

// accounts created by the admin, provisional password not changed yet
db.insert(t.users)
  .values({
    id: uuidv7(),
    username: "second-admin",
    displayName: "Second Admin",
    passwordHash,
    role: "admin",
    mustChangePassword: false,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  })
  .run();
for (const p of PROJECTS) {
  db.insert(t.users)
    .values({
      id: uuidv7(),
      username: `nouveau-${p}`,
      displayName: `Nouveau ${p}`,
      passwordHash,
      role: "coach",
      mustChangePassword: true,
      active: true,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
}
