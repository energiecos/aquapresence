import { it, expect } from "vitest";
import { uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, get, login, post } from "../test-utils.js";
import {
  auditLog,
  authSessions,
  attendance,
  groups,
  swimmers,
  trash,
  enrollments,
} from "../db/schema.js";

async function setup() {
  const w = await adminWorld(),
    { app, db, groupId, adminCookie, coachCookie } = w;
  const now = new Date().toISOString();
  const id = uuidv7(),
    url = "/api/admin/trash";
  const profile = {
    id,
    firstName: "Exemple",
    lastName: "Test",
    birthDate: "2011-02-08",
    birthYear: 2011,
    notes: "Ne pas afficher",
    groupId,
    createdAt: now,
    updatedAt: now,
    createdBy: w.coach.id,
  };
  db.insert(swimmers).values(profile).run();
  const sessionId = w.addSession(0);
  db.insert(attendance)
    .values({
      sessionId,
      swimmerId: id,
      status: "present",
      comment: "Privé",
      updatedBy: w.admin.id,
      updatedAt: now,
    })
    .run();
  const remove = () =>
    app.inject({
      method: "DELETE",
      url: "/api/swimmers/" + id,
      headers: { cookie: coachCookie, "x-requested-with": "test" },
    });
  const list = () => get(app, url, adminCookie);
  return { ...w, now, id, profile, url, sessionId, remove, list };
}
it("keeps the bin private, restores the creator’s entry plus comments once and refuses name conflicts", async () => {
  const w = await setup();
  try {
    const { db, app, adminCookie, coachCookie, url, profile } = w;
    expect((await w.remove()).statusCode).toBe(200);
    expect((await get(app, url, coachCookie)).statusCode).toBe(403);
    const bin = await w.list();
    expect(bin.json().items).toHaveLength(1);
    expect(bin.body).not.toContain("Privé");
    expect(bin.body).not.toContain("2011-02-08");
    expect(bin.body).not.toContain("Ne pas afficher");
    expect(bin.json().items[0].author).toBe(w.coach.displayName);
    const restore = (cookie = adminCookie) =>
      post(app, url + "/" + bin.json().items[0].id, { action: "restore" }, cookie);
    expect((await restore(coachCookie)).statusCode).toBe(403);
    const other = uuidv7();
    db.insert(swimmers)
      .values({ ...profile, id: other })
      .run();
    expect((await restore()).statusCode).toBe(409);
    expect(db.select().from(attendance).get()?.comment).toBeNull();
    db.update(swimmers).set({ firstName: "Autre" }).where(eq(swimmers.id, other)).run();
    expect((await restore()).statusCode).toBe(200);
    expect((await restore()).statusCode).toBe(409);
    expect(db.select().from(attendance).get()?.comment).toBe("Privé");
    expect(db.select().from(swimmers).where(eq(swimmers.id, w.id)).get()).toMatchObject({
      birthYear: 2011,
      deletedAt: null,
    });
    expect((await w.list()).json().items).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});

it("protects the original delay, requires explicit purge and never restores purged data", async () => {
  const w = await setup();
  try {
    const { db, app, adminCookie, url } = w;
    const delay = (previous: number, days: number, cookie = adminCookie) =>
      post(app, url + "/delay", { previous, days }, cookie);
    expect((await delay(30, 2, w.coachCookie)).statusCode).toBe(403);
    expect((await delay(30, 0)).statusCode).toBe(400);
    expect((await delay(30, 2)).statusCode).toBe(200);
    expect((await delay(30, 1)).statusCode).toBe(409);
    await w.remove();
    expect((await delay(2, 1)).statusCode).toBe(200);
    const row = (await w.list()).json().items[0];
    expect(Date.parse(row.purgeAfter) - Date.parse(row.createdAt)).toBe(2 * 86400000);
    const purge = (confirm: string) =>
      post(app, url + "/" + row.id, { action: "purge", confirm }, adminCookie);
    expect((await purge("PURGER")).statusCode).toBe(409);
    db.update(trash).set({ purgeAfter: "2000-01-01T00:00:00.000Z" }).run();
    expect((await purge("oui")).statusCode).toBe(400);
    // A session left open cannot erase for good, only put back.
    db.update(authSessions)
      .set({ createdAt: new Date(Date.now() - 6 * 60_000).toISOString() })
      .run();
    const refused = await purge("PURGER");
    expect(refused.statusCode).toBe(403);
    expect(refused.body).toContain("Confirmer mon identité");
    expect((await delay(1, 30)).statusCode).toBe(403);
    expect(db.select().from(trash).all()).toHaveLength(1);
    const fresh = await login(app, "admin");
    const again = { action: "purge", confirm: "PURGER" };
    expect((await post(app, url + "/" + row.id, again, fresh)).statusCode).toBe(200);
    expect(
      (await post(app, url + "/" + row.id, { action: "restore" }, adminCookie)).statusCode,
    ).toBe(409);
    expect(db.select().from(trash).all()).toHaveLength(0);
    expect(db.select().from(swimmers).get()?.birthDate).toBeNull();
    expect(
      db
        .select()
        .from(auditLog)
        .all()
        .map((row) => row.action),
    ).toContain("trash.purge");
  } finally {
    await w.app.close();
  }
});

it("recovers a group with shared identities and preserves changes in the other group", async () => {
  const w = await setup();
  try {
    const { app, db, adminCookie, groupId, profile, url, now } = w;
    const other = uuidv7(),
      second = uuidv7(),
      personId = uuidv7();
    db.insert(groups)
      .values({ id: other, name: "Autre", color: "#008811", createdAt: now, updatedAt: now })
      .run();
    db.insert(swimmers)
      .values({ ...profile, id: second, groupId: other })
      .run();
    for (const swimmerId of [w.id, second])
      db.insert(enrollments)
        .values({ personId, swimmerId, seasonId: w.seasonId, startDate: w.today, endDate: w.today })
        .run();
    const path = "/api/admin/groups/" + groupId;
    const plan = (await get(app, path + "/deletion", adminCookie)).json();
    const removed = await app.inject({
      method: "DELETE",
      url: path,
      payload: { force: true, name: plan.name, confirmation: plan.confirmation },
      headers: { cookie: adminCookie, "x-requested-with": "test" },
    });
    expect(removed.statusCode, removed.body).toBe(200);
    const row = (await w.list()).json().items[0];
    const restore = () => post(app, url + "/" + row.id, { action: "restore" }, adminCookie);
    db.update(groups).set({ name: "poissons" }).where(eq(groups.id, other)).run();
    expect((await restore()).statusCode).toBe(409);
    db.update(groups).set({ name: "Autre" }).where(eq(groups.id, other)).run();
    db.update(swimmers).set({ notes: "Nouvelle note" }).where(eq(swimmers.id, second)).run();
    const result = await restore();
    expect(result.statusCode, result.body).toBe(200);
    expect(db.select().from(enrollments).all()).toHaveLength(2);
    expect(db.select().from(swimmers).where(eq(swimmers.id, second)).get()?.notes).toBe(
      "Nouvelle note",
    );
    expect(db.select().from(attendance).get()?.comment).toBe("Privé");
    expect(db.$client.pragma("foreign_key_check")).toEqual([]);
  } finally {
    await w.app.close();
  }
});
