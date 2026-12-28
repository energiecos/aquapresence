import { addDays, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { attendance, auditLog, groups, seasons, sessions, slots, swimmers } from "../db/schema.js";
import { ensureSessionsForRange } from "../services/sessionFactory.js";
import { adminWorld, get, login, PASSWORD, patch, post } from "../test-utils.js";

const ID = uuidv7();
const body = (res: { body: string }) => JSON.parse(res.body);
const actions = (db: Awaited<ReturnType<typeof adminWorld>>["db"]) =>
  db
    .select()
    .from(auditLog)
    .all()
    .map((a) => a.action);

describe("admin access", () => {
  // [method, url, body]: every admin route, refused to anonymous (401) and coach (403).
  const ROUTES: [string, string, object?][] = [
    ["GET", "/users"],
    ["POST", "/users", { username: "xyz", displayName: "X", role: "coach" }],
    ["PATCH", `/users/${ID}`, { active: false }],
    ["POST", `/users/${ID}/reset-password`, {}],
    ["GET", "/groups"],
    ["GET", `/groups/${ID}/deletion`],
    ["DELETE", `/groups/${ID}`],
    ["POST", "/groups", { name: "G", color: "#000000" }],
    ["PATCH", `/groups/${ID}`, { name: "G" }],
    ["GET", `/groups/${ID}/slots`],
    ["POST", `/groups/${ID}/slots`, { weekday: 1, startTime: "10:00", endTime: "11:00" }],
    ["PATCH", `/slots/${ID}`, { active: false }],
    ["POST", `/sessions/${ID}/assign`, { coachId: null, locked: false }],
    ["GET", "/planning?from=2026-01-01&to=2026-01-07"],
    ["GET", "/planning.pdf?week=2026-01-01"],
    ["GET", "/seasons"],
    ["POST", "/seasons", { label: "L", startDate: "2030-09-01", endDate: "2031-08-31" }],
    ["POST", `/seasons/${ID}/activate`, {}],
    ["POST", `/seasons/${ID}/close`, {}],
    ["POST", `/seasons/${ID}/reopen`, {}],
    ["GET", "/archives"],
    ["GET", "/archives/S/presences_club_S.xlsx"],
    ["GET", "/overview"],
    ["GET", "/audit"],
  ];

  it.each(ROUTES)("%s %s: 401 anonymous, 403 coach", async (method, url, payload) => {
    const w = await adminWorld();
    const call = (cookie?: string) =>
      w.app.inject({
        method: method as "GET",
        url: `/api/admin${url}`,
        payload,
        headers: { "x-requested-with": "test", ...(cookie ? { cookie } : {}) },
      });
    expect((await call()).statusCode).toBe(401);
    const res = await call(w.coachCookie);
    expect(res.statusCode).toBe(403);
    expect(body(res).error.code).toBe("FORBIDDEN");
  });
});

describe("group deletion", () => {
  async function setup() {
    const w = await adminWorld();
    const remove = (payload: object = {}, cookie = w.adminCookie) =>
      w.app.inject({
        method: "DELETE",
        url: "/api/admin/groups/" + w.groupId,
        headers: { cookie, "x-requested-with": "test" },
        payload,
      });
    const preview = async () =>
      body(await get(w.app, "/api/admin/groups/" + w.groupId + "/deletion", w.adminCookie));
    return { ...w, remove, preview };
  }
  it("deletes an empty archived group once and records the action", async () => {
    const w = await setup();
    await patch(w.app, "/api/admin/groups/" + w.groupId, { archived: true }, w.adminCookie);
    expect((await w.remove()).statusCode).toBe(200);
    expect((await w.remove()).statusCode).toBe(404);
    expect(actions(w.db)).toContain("group.delete");
  });
  it("requires a fresh preview and the name, rolls back failures and isolates other groups", async () => {
    const w = await setup();
    const now = new Date().toISOString();
    const other = uuidv7();
    w.db
      .insert(groups)
      .values({ id: other, name: "Autre", color: "#0088ff", createdAt: now, updatedAt: now })
      .run();
    const slot = uuidv7();
    w.db
      .insert(slots)
      .values({
        id: slot,
        groupId: w.groupId,
        weekday: 1,
        startTime: "10:00",
        endTime: "11:00",
        updatedAt: now,
      })
      .run();
    const current = w.addSession(0, { slotId: slot, coachLocked: true });
    const old = w.addSession(-1, { groupId: other });
    const ids = [uuidv7(), uuidv7(), uuidv7()];
    const [active, archived, moved] = ids as [string, string, string];
    w.db
      .insert(swimmers)
      .values(
        ids.map((id) => ({
          id,
          groupId: id === moved ? other : w.groupId,
          archived: id === archived,
          firstName: "Jane",
          lastName: "Test",
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();
    const mark = (sessionId: string, swimmerId: string) =>
      w.db
        .insert(attendance)
        .values({
          sessionId,
          swimmerId,
          status: "present",
          comment: "Test",
          updatedBy: w.admin.id,
          updatedAt: now,
        })
        .run();
    mark(current, active);
    mark(current, moved);
    mark(old, active);
    mark(old, moved);
    w.db.update(seasons).set({ status: "closed" }).run();
    const plan = await w.preview();
    expect(plan).toMatchObject({
      name: "Poissons",
      activeSwimmers: 1,
      archivedSwimmers: 1,
      slots: 1,
      sessions: 1,
      closedSessions: 1,
      marks: 2,
      externalMarks: 1,
      forceRequired: true,
    });
    const force = { force: true, name: plan.name, confirmation: plan.confirmation };
    expect((await w.remove(force, w.coachCookie)).statusCode).toBe(403);
    expect((await w.remove({ force: true })).statusCode).toBe(400);
    expect((await w.remove({ ...force, name: "Autre" })).statusCode).toBe(409);
    mark(current, archived);
    expect((await w.remove(force)).statusCode).toBe(409);
    force.confirmation = (await w.preview()).confirmation;
    w.db.$client.exec(
      "CREATE TRIGGER stop_delete BEFORE DELETE ON groups BEGIN SELECT RAISE(ABORT,'test'); END",
    );
    expect((await w.remove(force)).statusCode).toBe(500);
    expect(w.db.select().from(attendance).all()).toHaveLength(5);
    expect(actions(w.db)).not.toContain("group.force-delete");
    w.db.$client.exec("DROP TRIGGER stop_delete");
    const result = await w.remove(force);
    expect(result.statusCode, result.body).toBe(200);
    expect(
      w.db
        .select()
        .from(groups)
        .all()
        .map((g) => g.id),
    ).toEqual([other]);
    expect(w.db.select().from(slots).all()).toHaveLength(0);
    expect(
      w.db
        .select()
        .from(sessions)
        .all()
        .map((s) => s.id),
    ).toEqual([old]);
    expect(w.db.select().from(swimmers).where(eq(swimmers.id, archived)).get()).toBeUndefined();
    expect(w.db.select().from(swimmers).where(eq(swimmers.id, active)).get()).toMatchObject({
      groupId: other,
      deletedAt: expect.any(String),
      lastName: "Nageur",
    });
    expect(w.db.select().from(swimmers).where(eq(swimmers.id, moved)).get()?.lastName).toBe("Test");
    const remaining = w.db.select().from(attendance).all();
    expect(remaining).toHaveLength(2);
    expect(remaining.find((a) => a.swimmerId === active)?.comment).toBeNull();
    expect(remaining.find((a) => a.swimmerId === moved)?.comment).toBe("Test");
    expect(actions(w.db)).toContain("group.force-delete");
    expect(w.db.$client.pragma("foreign_key_check")).toEqual([]);
    expect((await w.remove(force)).statusCode).toBe(404);
    const bin = (await get(w.app, "/api/admin/trash", w.adminCookie)).json();
    expect(bin.items).toHaveLength(1);
    const restored = await post(
      w.app,
      "/api/admin/trash/" + bin.items[0].id,
      { action: "restore" },
      w.adminCookie,
    );
    expect(restored.statusCode, restored.body).toBe(200);
    expect(
      w.db
        .select()
        .from(attendance)
        .all()
        .filter((a) => a.comment === "Test"),
    ).toHaveLength(5);
    expect(w.db.select().from(slots).all()).toHaveLength(1);
    expect(w.db.select().from(sessions).all()).toHaveLength(2);
    expect(w.db.$client.pragma("foreign_key_check")).toEqual([]);
  });
  it("keeps groups with sessions", async () => {
    const w = await setup();
    w.addSession(0);
    expect((await w.remove()).statusCode).toBe(409);
  });
  it("keeps groups with archived swimmers", async () => {
    const w = await setup();
    const now = new Date().toISOString();
    w.db
      .insert(swimmers)
      .values({
        id: uuidv7(),
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        archived: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    expect((await w.remove()).statusCode).toBe(409);
  });
});
describe("users", () => {
  it("creates a coach with a one-time provisional password", async () => {
    const w = await adminWorld();
    const res = await post(
      w.app,
      "/api/admin/users",
      { username: "marie", displayName: "Marie", role: "coach" },
      w.adminCookie,
    );
    expect(res.statusCode).toBe(201);
    const { user, temporaryPassword } = body(res);
    expect(user.mustChangePassword).toBe(true);
    expect(user.passwordHash).toBeUndefined();
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(10);
    expect(
      (await post(w.app, "/api/auth/login", { username: "marie", password: temporaryPassword }))
        .statusCode,
    ).toBe(200);
    expect(body(await get(w.app, "/api/admin/users", w.adminCookie)).users).toHaveLength(4);
    expect(actions(w.db)).toContain("user.create");

    const dup = await post(
      w.app,
      "/api/admin/users",
      { username: "marie", displayName: "M", role: "coach" },
      w.adminCookie,
    );
    expect(dup.statusCode).toBe(409);
    expect(body(dup).error.code).toBe("CONFLICT");
  });

  it("reset-password gives a new provisional password and kills old sessions", async () => {
    const w = await adminWorld();
    const res = await post(
      w.app,
      `/api/admin/users/${w.coach.id}/reset-password`,
      {},
      w.adminCookie,
    );
    const { temporaryPassword } = body(res);
    expect((await get(w.app, "/api/auth/me", w.coachCookie)).statusCode).toBe(401);
    expect(
      (await post(w.app, "/api/auth/login", { username: "coach", password: PASSWORD })).statusCode,
    ).toBe(401);
    const again = await post(w.app, "/api/auth/login", {
      username: "coach",
      password: temporaryPassword,
    });
    expect(body(again).user.mustChangePassword).toBe(true);
    expect(actions(w.db)).toContain("user.reset-password");
  });

  it("deactivation frees future unlocked sessions, lists locked ones, keeps the past", async () => {
    const w = await adminWorld();
    const other = await login(w.app, "coach2");
    const mine = { coachId: w.coach2.id };
    const freeable = w.addSession(3, mine);
    const locked = w.addSession(4, { ...mine, coachLocked: true });
    const past = w.addSession(-3, mine);
    const res = await patch(
      w.app,
      `/api/admin/users/${w.coach2.id}`,
      { active: false },
      w.adminCookie,
    );
    expect(res.statusCode).toBe(200);
    const out = body(res);
    expect(out.user.active).toBe(false);
    expect(out.freedSessions).toBe(1);
    expect(out.lockedSessions.map((s: { id: string }) => s.id)).toEqual([locked]);
    const coachOf = (id: string) =>
      w.db.select().from(sessions).where(eq(sessions.id, id)).get()!.coachId;
    expect(coachOf(freeable)).toBeNull();
    expect(coachOf(locked)).toBe(w.coach2.id);
    expect(coachOf(past)).toBe(w.coach2.id);
    expect((await get(w.app, "/api/auth/me", other)).statusCode).toBe(401);
    expect(actions(w.db)).toEqual(expect.arrayContaining(["user.deactivate", "session.assign"]));
  });

  it("an admin cannot deactivate or demote themselves", async () => {
    const w = await adminWorld();
    for (const payload of [{ active: false }, { role: "coach" }]) {
      expect(
        (await patch(w.app, `/api/admin/users/${w.admin.id}`, payload, w.adminCookie)).statusCode,
      ).toBe(400);
    }
    expect(
      (await patch(w.app, `/api/admin/users/${ID}`, { active: false }, w.adminCookie)).statusCode,
    ).toBe(404);
  });
});

describe("groups and slots", () => {
  it("lists the headcount (archived swimmers excluded), renames, archives", async () => {
    const w = await adminWorld();
    const now = new Date().toISOString();
    const swimmer = (archived: boolean) =>
      w.db
        .insert(swimmers)
        .values({
          id: uuidv7(),
          groupId: w.groupId,
          firstName: "A",
          lastName: "B",
          archived,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    swimmer(false);
    swimmer(false);
    swimmer(true);
    const list = body(await get(w.app, "/api/admin/groups", w.adminCookie)).groups;
    expect(list[0].swimmerCount).toBe(2);

    const created = await post(
      w.app,
      "/api/admin/groups",
      { name: "Dauphins", color: "#112233" },
      w.adminCookie,
    );
    expect(created.statusCode).toBe(201);
    const id = body(created).group.id;
    const upd = await patch(
      w.app,
      `/api/admin/groups/${id}`,
      { name: "Requins", archived: true },
      w.adminCookie,
    );
    expect(body(upd).group).toMatchObject({ name: "Requins", archived: true, color: "#112233" });
    expect(
      (await post(w.app, "/api/admin/groups", { name: "X", color: "red" }, w.adminCookie))
        .statusCode,
    ).toBe(400);
    expect(
      (await patch(w.app, `/api/admin/groups/${ID}`, { name: "X" }, w.adminCookie)).statusCode,
    ).toBe(404);
    expect(actions(w.db)).toEqual(expect.arrayContaining(["group.create", "group.update"]));
  });

  it("validates slots; a patch only changes future sessions when applyToFuture is set", async () => {
    const w = await adminWorld();
    const url = `/api/admin/groups/${w.groupId}/slots`;
    const slot = { weekday: 3, startTime: "18:00", endTime: "19:00", location: "Bassin A" };
    expect((await post(w.app, url, { ...slot, endTime: "17:00" }, w.adminCookie)).statusCode).toBe(
      400,
    );
    expect(
      (await post(w.app, url, { ...slot, defaultCoachId: ID }, w.adminCookie)).statusCode,
    ).toBe(400);
    const res = await post(
      w.app,
      url,
      { ...slot, defaultCoachId: w.coach.id, coachLocked: true },
      w.adminCookie,
    );
    expect(res.statusCode).toBe(201);
    const slotId = body(res).slot.id;
    expect(body(await get(w.app, url, w.adminCookie)).slots).toHaveLength(1);

    ensureSessionsForRange(w.db, addDays(w.today, 1), addDays(w.today, 14), w.admin.id);
    const rows = () => w.db.select().from(sessions).where(eq(sessions.slotId, slotId)).all();
    expect(rows().length).toBeGreaterThan(0);

    // Default: existing sessions untouched.
    await patch(
      w.app,
      `/api/admin/slots/${slotId}`,
      { startTime: "19:00", endTime: "20:00", defaultCoachId: w.coach2.id },
      w.adminCookie,
    );
    expect(rows().every((s) => s.startTime === "18:00" && s.coachId === w.coach.id)).toBe(true);

    // applyToFuture: rewritten, lock kept (not in the patch), audited per session.
    const out = body(
      await patch(
        w.app,
        `/api/admin/slots/${slotId}`,
        { startTime: "17:00", endTime: "18:00", applyToFuture: true },
        w.adminCookie,
      ),
    );
    expect(out.updatedSessions).toBe(rows().length);
    expect(
      rows().every(
        (s) => s.startTime === "17:00" && s.endTime === "18:00" && s.coachId === w.coach.id,
      ),
    ).toBe(true);
    const out2 = body(
      await patch(
        w.app,
        `/api/admin/slots/${slotId}`,
        { coachLocked: false, applyToFuture: true },
        w.adminCookie,
      ),
    );
    expect(out2.slot.coachId).toBeUndefined();
    expect(rows().every((s) => s.coachId === w.coach2.id && !s.coachLocked)).toBe(true);
    expect(actions(w.db)).toContain("session.assign");
  });
});

describe("seasons", () => {
  it("creates planned seasons, refuses overlaps and a second active one", async () => {
    const w = await adminWorld();
    const next = {
      label: "Suivante",
      startDate: addDays(w.today, 201),
      endDate: addDays(w.today, 500),
    };
    const res = await post(w.app, "/api/admin/seasons", next, w.adminCookie);
    expect(res.statusCode).toBe(201);
    const season = body(res).season;
    expect(season.status).toBe("planned");

    const overlap = await post(
      w.app,
      "/api/admin/seasons",
      { ...next, label: "Autre", startDate: addDays(w.today, 150) },
      w.adminCookie,
    );
    expect(overlap.statusCode).toBe(409);
    const clash = await post(
      w.app,
      "/api/admin/seasons",
      { ...next, startDate: addDays(w.today, 600), endDate: addDays(w.today, 700) },
      w.adminCookie,
    );
    expect(body(clash).error.code).toBe("CONFLICT"); // same label
    expect(
      (
        await post(
          w.app,
          "/api/admin/seasons",
          { ...next, label: "Z", endDate: next.startDate },
          w.adminCookie,
        )
      ).statusCode,
    ).toBe(400);

    expect(
      body(await post(w.app, `/api/admin/seasons/${season.id}/activate`, {}, w.adminCookie)).error
        .code,
    ).toBe("CONFLICT");
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    expect(
      body(await post(w.app, `/api/admin/seasons/${season.id}/activate`, {}, w.adminCookie)).season
        .status,
    ).toBe("active");
    const closed = await post(
      w.app,
      `/api/admin/seasons/${w.seasonId}/activate`,
      {},
      w.adminCookie,
    );
    expect(closed.statusCode).toBe(409);
    expect(body(closed).error.code).toBe("SEASON_CLOSED");
    expect(body(await get(w.app, "/api/admin/seasons", w.adminCookie)).seasons).toHaveLength(2);
    expect(actions(w.db)).toEqual(expect.arrayContaining(["season.create", "season.activate"]));
  });
});

describe("audit", () => {
  it("is paginated, newest first, and filterable by action", async () => {
    const w = await adminWorld();
    for (const name of ["A", "B", "C"]) {
      await post(w.app, "/api/admin/groups", { name, color: "#000000" }, w.adminCookie);
    }
    await patch(w.app, `/api/admin/users/${w.coach.id}`, { displayName: "Coach" }, w.adminCookie);
    const all = body(await get(w.app, "/api/admin/audit?pageSize=2", w.adminCookie));
    expect(all).toMatchObject({ total: 4, page: 1, pageSize: 2 });
    expect(all.items[0]).toMatchObject({
      action: "user.update",
      userName: "admin",
      entity: "user",
    });
    const p2 = body(await get(w.app, "/api/admin/audit?pageSize=2&page=2", w.adminCookie));
    expect(p2.items).toHaveLength(2);
    const filtered = body(await get(w.app, "/api/admin/audit?action=group.create", w.adminCookie));
    expect(filtered.total).toBe(3);
    expect(filtered.items[0].payload).toMatchObject({ name: "C" });
    expect((await get(w.app, "/api/admin/audit?pageSize=1000", w.adminCookie)).statusCode).toBe(
      400,
    );
  });
});
