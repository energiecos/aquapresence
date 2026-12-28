import { addDays, PERMISSIONS, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  auditLog,
  enrollments,
  groups,
  memberFiles,
  seasons,
  swimmers,
  userDelegations,
} from "../db/schema.js";
import { purgeMemberFiles } from "../services/memberFiles.js";
import { adminWorld, get, patch, post } from "../test-utils.js";

const URL = "/api/admin/files";

async function world() {
  const w = await adminWorld();
  const now = new Date().toISOString();
  const add = (o: Partial<typeof swimmers.$inferInsert> = {}) => {
    const id = uuidv7();
    w.db
      .insert(swimmers)
      .values({
        id,
        groupId: w.groupId,
        firstName: "Zoé",
        lastName: "Test",
        createdAt: now,
        updatedAt: now,
        ...o,
      })
      .run();
    return id;
  };
  const files = async (query = "") => (await get(w.app, URL + query, w.adminCookie)).json();
  const set = (id: string, field: string, received = true, seasonId = w.seasonId) =>
    patch(w.app, URL, { seasonId, field, received, ids: [id] }, w.adminCookie);
  return { ...w, add, files, set };
}

it("keeps the statuses to administrators, whatever the delegated permissions", async () => {
  const w = await world();
  try {
    const id = w.add();
    w.db
      .insert(userDelegations)
      .values({ userId: w.coach.id, grants: { permissions: [...PERMISSIONS], grantGroups: null } })
      .run();
    expect((await get(w.app, "/api/admin/payroll", w.coachCookie)).statusCode).not.toBe(403);
    expect((await get(w.app, URL)).statusCode).toBe(401);
    expect((await get(w.app, URL, w.coachCookie)).statusCode).toBe(403);
    const body = { seasonId: w.seasonId, field: "fee", received: true, ids: [id] };
    expect((await patch(w.app, URL, body, w.coachCookie)).statusCode).toBe(403);
    expect(w.db.select().from(memberFiles).all()).toEqual([]);
    expect((await w.set(id, "fee")).statusCode).toBe(200);
    expect((await w.set(id, "amount")).statusCode).toBe(400);
    // Nothing reaches the coaches' devices, and the log never tells what was received.
    const pull = await get(w.app, "/api/sync/bootstrap", w.coachCookie);
    expect(pull.statusCode).toBe(200);
    expect(pull.body).toContain(id);
    expect(pull.body).not.toMatch(/licence|consent|"fee"/);
    const log = w.db.select().from(auditLog).where(eq(auditLog.action, "file.update")).all();
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toContain("received");
  } finally {
    await w.app.close();
  }
});

it("shows one line per person, ignores the authorization of adults and locks a closed season", async () => {
  const w = await world();
  try {
    const second = uuidv7();
    const now = new Date().toISOString();
    w.db
      .insert(groups)
      .values({ id: second, name: "Dauphins", color: "#112233", createdAt: now, updatedAt: now })
      .run();
    const a = w.add();
    const b = w.add({ groupId: second });
    const adult = w.add({ lastName: "Adulte", birthDate: addDays(w.today, -19 * 366) });
    const unknown = w.add({
      lastName: "Limite",
      birthYear: Number(w.today.slice(0, 4)) - 18,
    });
    const period = { seasonId: w.seasonId, startDate: w.today, endDate: w.today };
    w.db
      .insert(enrollments)
      .values([a, b].map((swimmerId) => ({ swimmerId, personId: a, ...period })))
      .run();
    await w.set(b, "licence");
    const { members, season } = await w.files();
    expect(season).toMatchObject({ id: w.seasonId, keptUntil: addDays(w.today, 200 + 365) });
    expect(members).toHaveLength(3);
    const line = members.find((m: { id: string }) => [a, b].includes(m.id));
    expect(line).toMatchObject({ licence: true, fee: false });
    expect(line.groups.sort()).toEqual(["Dauphins", "Poissons"]);
    expect(members.find((m: { id: string }) => m.id === adult).adult).toBe(true);
    expect(members.find((m: { id: string }) => m.id === unknown).adult).toBe(false);
    // Unticking clears both cards.
    await w.set(a, "licence", false);
    expect((await w.files()).members.some((m: { licence: boolean }) => m.licence)).toBe(false);
    await w.set(adult, "fee");
    w.db.update(seasons).set({ status: "closed" }).run();
    expect((await w.set(a, "fee")).statusCode).toBe(409);
    const closed = await w.files("?seasonId=" + w.seasonId);
    expect(closed.members.map((m: { id: string }) => m.id)).toContain(adult);
  } finally {
    await w.app.close();
  }
});

it("erases the statuses after the end of the following season, or one year without one", async () => {
  const w = await world();
  try {
    const id = w.add();
    await w.set(id, "licence");
    const end = addDays(w.today, 200);
    expect(purgeMemberFiles(w.db, addDays(end, 365))).toBe(0);
    const next = uuidv7();
    w.db
      .insert(seasons)
      .values({
        id: next,
        label: "T",
        startDate: addDays(end, 1),
        endDate: addDays(end, 300),
        status: "planned",
      })
      .run();
    await w.set(id, "licence", true, next);
    expect(purgeMemberFiles(w.db, addDays(end, 300))).toBe(0);
    expect(purgeMemberFiles(w.db, addDays(end, 301))).toBe(1);
    expect(w.db.select().from(memberFiles).all()).toMatchObject([{ seasonId: next }]);
  } finally {
    await w.app.close();
  }
});

it("follows a deleted card to the bin and back", async () => {
  const w = await world();
  try {
    const id = w.add();
    await w.set(id, "consent");
    const gone = await w.app.inject({
      method: "DELETE",
      url: "/api/swimmers/" + id,
      headers: { cookie: w.adminCookie, "x-requested-with": "test" },
    });
    expect(gone.statusCode).toBe(200);
    expect(w.db.select().from(memberFiles).all()).toEqual([]);
    const { items } = (await get(w.app, "/api/admin/trash", w.adminCookie)).json();
    const back = await post(
      w.app,
      "/api/admin/trash/" + items[0].id,
      { action: "restore" },
      w.adminCookie,
    );
    expect(back.statusCode, back.body).toBe(200);
    expect(w.db.select().from(memberFiles).all()).toMatchObject([{ consent: true, fee: false }]);
  } finally {
    await w.app.close();
  }
});

it("ticks several people at once or nobody, and counts what is missing for the dashboard", async () => {
  const w = await world();
  try {
    const ids = [w.add(), w.add({ lastName: "Autre", birthYear: 1980 })];
    const count = async () =>
      (await get(w.app, "/api/admin/overview", w.adminCookie)).json().incompleteFiles;
    expect(await count()).toBeNull();
    const many = (field: string, list: string[], received = true) =>
      patch(w.app, URL, { seasonId: w.seasonId, field, received, ids: list }, w.adminCookie);
    expect((await many("licence", [...ids, uuidv7()])).statusCode).toBe(404);
    expect(w.db.select().from(memberFiles).all()).toEqual([]);
    expect((await many("licence", ids)).statusCode).toBe(200);
    expect(await count()).toBe(2);
    await many("fee", ids);
    expect(await count()).toBe(1); // the adult needs no parental authorization
    expect(
      w.db.select().from(auditLog).where(eq(auditLog.action, "file.update")).all(),
    ).toHaveLength(4);
  } finally {
    await w.app.close();
  }
});
