import { addDays, isoWeekday, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { afterEach, vi, describe, expect, it } from "vitest";
import { auditLog, groups, seasons, sessions, slots, swimmers } from "../db/schema.js";
import { runSessionAction } from "../services/assignment.js";
import { parisNow } from "../services/sessionFactory.js";
import { adminWorld, get, login, patch, post, put } from "../test-utils.js";

const ID = uuidv7();
const body = (res: { body: string }) => JSON.parse(res.body);
const code = (res: { body: string }) => body(res).error.code;

/** adminWorld + a second coach's cookie + helpers. */
async function world() {
  const w = await adminWorld();
  const coach2Cookie = await login(w.app, "coach2");
  const audits = (action: string) =>
    w.db.select().from(auditLog).where(eq(auditLog.action, action)).all();
  const addSwimmer = (firstName: string) => {
    const id = uuidv7();
    const now = new Date().toISOString();
    w.db
      .insert(swimmers)
      .values({ id, groupId: w.groupId, firstName, lastName: "N", createdAt: now, updatedAt: now })
      .run();
    return id;
  };
  const owner = (id: string) =>
    w.db.select().from(sessions).where(eq(sessions.id, id)).get()!.coachId;
  const entry = (swimmerId: string, status = "present") => ({
    swimmerId,
    status,
    updatedAt: new Date().toISOString(),
  });
  return { ...w, coach2Cookie, audits, addSwimmer, owner, entry };
}

describe("coach access", () => {
  const ROUTES: [string, string, object?][] = [
    ["POST", "/swimmers", {}],
    ["PATCH", `/swimmers/${ID}`, {}],
    ["DELETE", `/swimmers/${ID}`],
    ["POST", "/sessions", {}],
    ["PATCH", `/sessions/${ID}`, {}],
    ["POST", `/sessions/${ID}/claim`],
    ["POST", `/sessions/${ID}/takeover`],
    ["POST", `/sessions/${ID}/release`],
    ["POST", `/sessions/${ID}/cancel`],
    ["GET", `/sessions/${ID}/attendance`],
    ["PUT", `/sessions/${ID}/attendance`, { entries: [] }],
    ["GET", "/today"],
  ];

  it.each(ROUTES)("%s %s: 401 anonymous", async (method, url, payload) => {
    const w = await adminWorld();
    const res = await w.app.inject({
      method: method as "GET",
      url: `/api${url}`,
      payload,
      headers: { "x-requested-with": "test" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("a coach reads the assigned group, sessions of colleagues included", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach2.id });
    const sw = w.addSwimmer("Léa");
    const now = new Date().toISOString();
    w.db
      .insert(groups)
      .values({ id: ID, name: "Orques", color: "#123456", createdAt: now, updatedAt: now })
      .run();
    const hidden = w.addSession(1, { groupId: ID, coachId: w.coach2.id });
    const read = async (url: string) => {
      const res = await get(w.app, `/api${url}`, w.coachCookie);
      expect(res.statusCode, url).toBe(200);
      return body(res);
    };
    const all = await read("/sync/bootstrap");
    expect(all.groups.map((g: { id: string }) => g.id)).toEqual([w.groupId]);
    expect(all.swimmers.map((x: { id: string }) => x.id)).toEqual([sw]);
    expect(all.sessions).toMatchObject([{ id: s, coachId: w.coach2.id }]);
    expect((await read(`/sessions/${s}/attendance`)).attendance).toEqual([]);
    const other = await get(w.app, `/api/sessions/${hidden}/attendance`, w.coachCookie);
    expect(other.statusCode).toBe(403);
  });
});

describe("a coach who is not responsible", () => {
  it("can neither write the roll call, nor edit, nor cancel, nor release", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const url = `/api/sessions/${s}`;
    const attempts = [
      await put(w.app, `${url}/attendance`, { entries: [] }, w.coach2Cookie),
      await patch(w.app, url, { notes: "x" }, w.coach2Cookie),
      await post(w.app, `${url}/cancel`, undefined, w.coach2Cookie),
      await post(w.app, `${url}/release`, undefined, w.coach2Cookie),
    ];
    for (const res of attempts) {
      expect(res.statusCode).toBe(403);
      expect(code(res)).toBe("NOT_SESSION_COACH");
    }
    expect(w.owner(s)).toBe(w.coach.id);
  });

  it("gets SESSION_UNASSIGNED on a free session, even for the admin", async () => {
    const w = await world();
    const s = w.addSession(1);
    for (const cookie of [w.coachCookie, w.adminCookie]) {
      const res = await put(w.app, `/api/sessions/${s}/attendance`, { entries: [] }, cookie);
      expect([res.statusCode, code(res)]).toEqual([409, "SESSION_UNASSIGNED"]);
    }
  });
});

describe("claim / takeover / release", () => {
  it("claim on a taken session → SESSION_TAKEN", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const res = await post(w.app, `/api/sessions/${s}/claim`, undefined, w.coach2Cookie);
    expect([res.statusCode, code(res)]).toEqual([409, "SESSION_TAKEN"]);
  });

  it("admin unlocks without changing the coach and stale changes are rejected", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id, coachLocked: true });
    const path = "/api/admin/sessions/" + s + "/assign";
    const data = {
      coachId: w.coach.id,
      locked: false,
      expected: { coachId: w.coach.id, locked: true },
    };
    expect((await post(w.app, path, data, w.coachCookie)).statusCode).toBe(403);
    expect((await post(w.app, path, data, w.adminCookie)).statusCode).toBe(200);
    expect((await post(w.app, path, { ...data, coachId: null }, w.adminCookie)).statusCode).toBe(
      409,
    );
    expect(w.owner(s)).toBe(w.coach.id);
    expect(
      (await post(w.app, "/api/sessions/" + s + "/release", undefined, w.coachCookie)).statusCode,
    ).toBe(200);
  });
  it("takeover on a locked session → SESSION_LOCKED; the admin may", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id, coachLocked: true });
    const res = await post(w.app, `/api/sessions/${s}/takeover`, undefined, w.coach2Cookie);
    expect([res.statusCode, code(res)]).toEqual([409, "SESSION_LOCKED"]);
    const rel = await post(w.app, `/api/sessions/${s}/release`, undefined, w.coachCookie);
    expect(code(rel)).toBe("SESSION_LOCKED");
    const claim = await post(
      w.app,
      `/api/sessions/${w.addSession(2, { coachLocked: true })}/claim`,
      undefined,
      w.coachCookie,
    );
    expect(code(claim)).toBe("SESSION_LOCKED");
    expect(w.owner(s)).toBe(w.coach.id);
    expect(
      (await post(w.app, `/api/sessions/${s}/takeover`, undefined, w.adminCookie)).statusCode,
    ).toBe(200);
  });

  it("takeover of an unlocked session moves it and writes from → to", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const res = await post(w.app, `/api/sessions/${s}/takeover`, undefined, w.coach2Cookie);
    expect(res.statusCode).toBe(200);
    expect(body(res).session).toMatchObject({ coachId: w.coach2.id, coachAssignedBy: w.coach2.id });
    expect(JSON.parse(w.audits("session.takeover")[0]!.payloadJson!)).toEqual({
      from: w.coach.id,
      to: w.coach2.id,
    });
  });

  it("release, then another coach claims; everything is audited", async () => {
    const w = await world();
    const s = w.addSession(1);
    const url = `/api/sessions/${s}`;
    expect((await post(w.app, `${url}/claim`, undefined, w.coachCookie)).statusCode).toBe(200);
    expect(code(await post(w.app, `${url}/claim`, undefined, w.coachCookie))).toBe(
      "ALREADY_SESSION_COACH",
    );
    expect((await post(w.app, `${url}/release`, undefined, w.coachCookie)).statusCode).toBe(200);
    expect(w.owner(s)).toBeNull();
    expect((await post(w.app, `${url}/claim`, undefined, w.coach2Cookie)).statusCode).toBe(200);
    expect(w.owner(s)).toBe(w.coach2.id);
    expect(w.audits("session.claim")).toHaveLength(2);
    expect(w.audits("session.release")).toHaveLength(1);
    expect(JSON.parse(w.audits("session.release")[0]!.payloadJson!)).toEqual({
      from: w.coach.id,
      to: null,
    });
  });

  it("two simultaneous claims → exactly one winner", async () => {
    const w = await world();
    const s = w.addSession(1);
    const [a, b] = await Promise.all([
      post(w.app, `/api/sessions/${s}/claim`, undefined, w.coachCookie),
      post(w.app, `/api/sessions/${s}/claim`, undefined, w.coach2Cookie),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(code(a.statusCode === 409 ? a : b)).toBe("SESSION_TAKEN");
    expect(w.audits("session.claim")).toHaveLength(1);
  });

  it("the guarded UPDATE refuses a stale read (claim decided on an outdated state)", async () => {
    const w = await world();
    const s = w.addSession(1);
    const stale = { ...(await import("../services/access.js")).loadSessionForWrite(w.db, s) };
    runSessionAction(w.db, w.coach2 as never, "claim", s); // someone else gets there first
    expect(() => runSessionAction(w.db, w.coach as never, "claim", s, stale)).toThrowError(
      expect.objectContaining({ code: "SESSION_TAKEN" }),
    );
    expect(w.owner(s)).toBe(w.coach2.id);
    expect(w.audits("session.claim")).toHaveLength(1);
  });
});

describe("cancel and edit", () => {
  it("the coach cancels; then nothing else works on the session", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const url = `/api/sessions/${s}`;
    expect((await post(w.app, `${url}/cancel`, undefined, w.coachCookie)).statusCode).toBe(200);
    expect(w.audits("session.cancel")).toHaveLength(1);
    expect(code(await post(w.app, `${url}/release`, undefined, w.coachCookie))).toBe(
      "SESSION_CANCELLED",
    );
    expect(code(await put(w.app, `${url}/attendance`, { entries: [] }, w.coachCookie))).toBe(
      "SESSION_CANCELLED",
    );
    expect(code(await post(w.app, `${url}/cancel`, undefined, w.adminCookie))).toBe(
      "SESSION_CANCELLED",
    );
  });

  it("a locked session is cancelled by the admin only", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id, coachLocked: true });
    const res = await post(w.app, `/api/sessions/${s}/cancel`, undefined, w.coachCookie);
    expect([res.statusCode, code(res)]).toEqual([409, "SESSION_LOCKED"]);
    expect(
      (await post(w.app, `/api/sessions/${s}/cancel`, undefined, w.adminCookie)).statusCode,
    ).toBe(200);
  });

  it("the coach edits time, place, notes and marks it done", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const first = w.addSwimmer("Ana");
    const other = w.addSwimmer("Luc");
    const path = "/api/sessions/" + s;
    expect((await patch(w.app, path, { status: "done" }, w.coachCookie)).statusCode).toBe(400);
    await put(w.app, path + "/attendance", { entries: [w.entry(first)] }, w.coachCookie);
    expect((await patch(w.app, path, { status: "done" }, w.coachCookie)).statusCode).toBe(400);
    await put(
      w.app,
      path + "/attendance",
      { entries: [w.entry(first), w.entry(other)] },
      w.coachCookie,
    );
    const res = await patch(
      w.app,
      `/api/sessions/${s}`,
      { startTime: "18:00", endTime: "19:30", location: "Bassin B", status: "done" },
      w.coachCookie,
    );
    expect(body(res).session).toMatchObject({
      startTime: "18:00",
      endTime: "19:30",
      location: "Bassin B",
      status: "done",
    });
    const bad = await patch(w.app, `/api/sessions/${s}`, { endTime: "17:00" }, w.coachCookie);
    expect([bad.statusCode, code(bad)]).toEqual([400, "VALIDATION_ERROR"]);
    expect(
      (await patch(w.app, `/api/sessions/${s}`, { status: "cancelled" }, w.coachCookie)).statusCode,
    ).toBe(400);
  });

  it("a closed season is read-only (409 SEASON_CLOSED)", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    expect(code(await patch(w.app, `/api/sessions/${s}`, { notes: "x" }, w.coachCookie))).toBe(
      "SEASON_CLOSED",
    );
    expect(
      code(await put(w.app, `/api/sessions/${s}/attendance`, { entries: [] }, w.coachCookie)),
    ).toBe("SEASON_CLOSED");
    expect(code(await post(w.app, `/api/sessions/${s}/release`, undefined, w.coachCookie))).toBe(
      "SEASON_CLOSED",
    );
  });
});

describe("ad-hoc sessions", () => {
  const input = (w: { groupId: string; today: string }, o: object = {}) => ({
    id: uuidv7(),
    groupId: w.groupId,
    date: addDays(w.today, 1),
    startTime: "20:00",
    endTime: "21:00",
    ...o,
  });

  it("the creator becomes responsible; audited; same id again → 409", async () => {
    const w = await world();
    const i = input(w);
    const res = await post(w.app, "/api/sessions", i, w.coach2Cookie);
    expect(res.statusCode).toBe(201);
    expect(body(res).session).toMatchObject({
      id: i.id,
      coachId: w.coach2.id,
      coachLocked: false,
      slotId: null,
    });
    expect(w.audits("session.create")).toHaveLength(1);
    expect(code(await post(w.app, "/api/sessions", i, w.coach2Cookie))).toBe("CONFLICT");
  });

  it("refuses an unknown group, a date outside any season, an inverted time, a closed season", async () => {
    const w = await world();
    expect(
      (await post(w.app, "/api/sessions", input(w, { groupId: ID }), w.coachCookie)).statusCode,
    ).toBe(404);
    expect(
      code(
        await post(
          w.app,
          "/api/sessions",
          input(w, { date: addDays(w.today, 900) }),
          w.coachCookie,
        ),
      ),
    ).toBe("VALIDATION_ERROR");
    expect(
      code(await post(w.app, "/api/sessions", input(w, { endTime: "19:00" }), w.coachCookie)),
    ).toBe("VALIDATION_ERROR");
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    expect(code(await post(w.app, "/api/sessions", input(w), w.coachCookie))).toBe("SEASON_CLOSED");
  });

  it("refuses an overlapping duplicate for a coach (ACL2-2) and a session already over today (SEC-12)", async () => {
    const w = await world();
    w.addSession(1, {
      coachId: w.coach.id,
      coachLocked: true,
      startTime: "20:00",
      endTime: "21:00",
    });
    const dup = input(w, { startTime: "20:30", endTime: "21:30" });
    expect(code(await post(w.app, "/api/sessions", dup, w.coach2Cookie))).toBe("CONFLICT");
    const after = input(w, { startTime: "21:00", endTime: "22:00" });
    expect((await post(w.app, "/api/sessions", after, w.coach2Cookie)).statusCode).toBe(201);
    expect((await post(w.app, "/api/sessions", dup, w.adminCookie)).statusCode).toBe(201);
    if (parisNow().time >= "00:01") {
      const over = input(w, { date: w.today, startTime: "00:00", endTime: "00:01" });
      expect(code(await post(w.app, "/api/sessions", over, w.coachCookie))).toBe("SESSION_LOCKED");
    }
  });

  it("from a locked slot, the slot's assignment applies (no lock bypass)", async () => {
    const w = await world();
    const slotId = uuidv7();
    w.db
      .insert(slots)
      .values({
        id: slotId,
        groupId: w.groupId,
        weekday: isoWeekday(addDays(w.today, 1)),
        startTime: "20:00",
        endTime: "21:00",
        defaultCoachId: w.coach.id,
        coachLocked: true,
        updatedAt: new Date().toISOString(),
      })
      .run();
    const res = await post(
      w.app,
      "/api/sessions",
      input(w, { slotId, date: addDays(w.today, 1), startTime: "09:00", location: "Autre" }),
      w.coach2Cookie,
    );
    expect(body(res).session).toMatchObject({
      coachId: w.coach.id,
      coachLocked: true,
      startTime: "20:00",
      location: null,
    });
  });
});

describe("attendance", () => {
  it("PUT replaces the whole roll call; the admin may after taking the session", async () => {
    const w = await world();
    const [a, b, c] = ["A", "B", "C"].map(w.addSwimmer) as [string, string, string];
    const s = w.addSession(1, { coachId: w.coach.id });
    const url = `/api/sessions/${s}/attendance`;
    const first = await put(
      w.app,
      url,
      { entries: [w.entry(a), w.entry(b, "absent")] },
      w.coachCookie,
    );
    expect(body(first).attendance).toHaveLength(2);
    const second = await put(
      w.app,
      url,
      { entries: [w.entry(b, "retard"), w.entry(c)] },
      w.coachCookie,
    );
    const rows = body(second).attendance as {
      swimmerId: string;
      status: string;
      updatedBy: string;
    }[];
    expect(rows.map((r) => [r.swimmerId, r.status]).sort()).toEqual(
      [
        [b, "retard"],
        [c, "present"],
      ].sort(),
    );
    expect(rows[0]!.updatedBy).toBe(w.coach.id);
    expect((await put(w.app, url, { entries: [] }, w.adminCookie)).statusCode).toBe(200);
    expect(body(await get(w.app, url, w.coach2Cookie)).attendance).toEqual([]);
  });

  it("a rejected PUT changes nothing (unknown swimmer, duplicate)", async () => {
    const w = await world();
    const a = w.addSwimmer("A");
    const s = w.addSession(1, { coachId: w.coach.id });
    const url = `/api/sessions/${s}/attendance`;
    await put(w.app, url, { entries: [w.entry(a)] }, w.coachCookie);
    expect(code(await put(w.app, url, { entries: [w.entry(a), w.entry(ID)] }, w.coachCookie))).toBe(
      "VALIDATION_ERROR",
    );
    expect(
      code(await put(w.app, url, { entries: [w.entry(a), w.entry(a, "absent")] }, w.coachCookie)),
    ).toBe("VALIDATION_ERROR");
    expect(body(await get(w.app, url, w.coachCookie)).attendance).toHaveLength(1);
  });
});

describe("swimmers", () => {
  const remove = (w: Awaited<ReturnType<typeof world>>, id: string, cookie: string, payload = {}) =>
    w.app.inject({
      method: "DELETE",
      url: "/api/swimmers/" + id,
      payload,
      headers: { cookie, "x-requested-with": "test" },
    });
  it("only the original creator or admin can delete, even after edits and audit purges", async () => {
    const w = await world();
    const id = uuidv7();
    const created = await post(
      w.app,
      "/api/swimmers",
      { id, groupId: w.groupId, firstName: "Léa", lastName: "Martin", createdBy: w.coach2.id },
      w.coachCookie,
    );
    expect(body(created).swimmer.createdBy).toBe(w.coach.id);
    const path = "/api/swimmers/" + id;
    await patch(
      w.app,
      path,
      { lastName: "Durand", archived: true, createdBy: w.coach2.id },
      w.coach2Cookie,
    );
    w.db.delete(auditLog).run();
    expect((await remove(w, id, w.coach2Cookie)).statusCode).toBe(403);
    expect(
      (await remove(w, id, w.coachCookie, { updatedAt: "2020-01-01T00:00:00.000Z" })).statusCode,
    ).toBe(409);
    expect((await remove(w, id, w.coachCookie)).statusCode).toBe(200);
    expect((await patch(w.app, path, { archived: false }, w.adminCookie)).statusCode).toBe(404);
    expect((await remove(w, id, w.adminCookie)).statusCode).toBe(404);
    expect(w.audits("swimmer.delete")).toHaveLength(1);
    expect(w.audits("swimmer.delete")[0]?.userId).toBe(w.coach.id);
    const deleted = await w.app.inject({
      method: "DELETE",
      url: "/api/admin/groups/" + w.groupId,
      headers: { cookie: w.adminCookie, "x-requested-with": "test" },
    });
    expect(deleted.statusCode).toBe(200);
  });
  it("admins erase legacy profiles, preserve anonymous attendance and prevent stale edits", async () => {
    const w = await world();
    const id = w.addSwimmer("Émilie");
    const sid = w.addSession(0, { coachId: w.coach.id });
    const path = "/api/sessions/" + sid + "/attendance";
    const entries = [{ ...w.entry(id), comment: "Commentaire nominatif" }];
    expect((await put(w.app, path, { entries }, w.coachCookie)).statusCode).toBe(200);
    expect((await remove(w, id, w.coachCookie)).statusCode).toBe(403);
    await patch(
      w.app,
      "/api/swimmers/" + id,
      { notes: "Test", birthDate: "2008-05-01" },
      w.adminCookie,
    );
    expect((await remove(w, id, w.adminCookie)).statusCode).toBe(200);
    const delta = body(
      await get(w.app, "/api/sync/bootstrap?since=2026-01-01T00:00:00.000Z", w.adminCookie),
    );
    expect(delta.swimmers[0]).toMatchObject({
      archived: true,
      deletedAt: expect.any(String),
      notes: null,
      birthDate: null,
      birthYear: null,
      firstName: "supprimé",
      lastName: "Nageur",
    });
    expect((await put(w.app, path, { entries }, w.coachCookie)).statusCode).toBe(400);
    expect(body(await put(w.app, path, { entries: [] }, w.coachCookie)).attendance).toMatchObject([
      { comment: null, status: "present" },
    ]);
  });
  it("a team coach creates, edits, moves once approved, and archives; each action is audited", async () => {
    const w = await world();
    const other = uuidv7();
    const now = new Date().toISOString();
    const { groups } = await import("../db/schema.js");
    w.db
      .insert(groups)
      .values({
        id: other,
        name: "Requins",
        coachIds: [w.coach.id, w.coach2.id],
        color: "#112233",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const id = uuidv7();
    const created = await post(
      w.app,
      "/api/swimmers",
      { id, groupId: w.groupId, firstName: "Léa", lastName: "Martin", birthYear: 2012 },
      w.coach2Cookie,
    );
    expect(created.statusCode).toBe(201);
    expect(
      code(
        await post(
          w.app,
          "/api/swimmers",
          { id, groupId: w.groupId, firstName: "L", lastName: "M" },
          w.coachCookie,
        ),
      ),
    ).toBe("CONFLICT");
    expect(
      (
        await post(
          w.app,
          "/api/swimmers",
          { id: uuidv7(), groupId: ID, firstName: "L", lastName: "M" },
          w.coachCookie,
        )
      ).statusCode,
    ).toBe(404);

    const url = `/api/swimmers/${id}`;
    expect(
      body(await patch(w.app, url, { lastName: "Durand" }, w.coachCookie)).swimmer,
    ).toMatchObject({ lastName: "Durand", updatedBy: w.coach.id });
    // On trial until approved: it changes group through its trial only.
    expect(code(await patch(w.app, url, { groupId: other }, w.coachCookie))).toBe("CONFLICT");
    expect(
      (
        await post(
          w.app,
          `/api/trials/${id}`,
          { action: "force", groupId: w.groupId },
          w.adminCookie,
        )
      ).statusCode,
    ).toBe(200);
    // A coach of both groups cannot skip that approval; the office moves directly.
    expect(code(await patch(w.app, url, { groupId: other }, w.coachCookie))).toBe("FORBIDDEN");
    expect(body(await patch(w.app, url, { groupId: other }, w.adminCookie)).swimmer.groupId).toBe(
      other,
    );
    const row = () => w.db.select().from(swimmers).where(eq(swimmers.id, id)).get();
    await patch(w.app, url, { archived: true }, w.coachCookie);
    expect(row()).toMatchObject({ groupId: other, archived: true });
    await patch(w.app, url, { archived: false }, w.coachCookie);
    expect(
      (await patch(w.app, `/api/swimmers/${ID}`, { lastName: "X" }, w.coachCookie)).statusCode,
    ).toBe(404);

    for (const a of ["create", "update", "move", "archive", "unarchive"]) {
      expect(w.audits(`swimmer.${a}`), a).toHaveLength(1);
    }
  });
});

describe("GET /today", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("creates today's sessions and sorts them into mine / available / others", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-05T05:30:00Z"));
    const w = await world();
    const addSlot = (startTime: string, defaultCoachId: string | null, coachLocked = false) =>
      w.db
        .insert(slots)
        .values({
          id: uuidv7(),
          groupId: w.groupId,
          weekday: isoWeekday(w.today),
          startTime,
          endTime: `${startTime.slice(0, 2)}:59`,
          defaultCoachId,
          coachLocked,
          updatedAt: new Date().toISOString(),
        })
        .run();
    addSlot("08:00", w.coach.id);
    w.addSession(0, { startTime: "09:00", endTime: "09:59" });
    addSlot("10:00", w.coach2.id, true);
    const [a, b] = [w.addSwimmer("A"), w.addSwimmer("B")];

    const first = body(await get(w.app, "/api/today", w.coachCookie));
    expect(first.mine).toHaveLength(1);
    expect(first.available).toHaveLength(1);
    expect(first.others).toHaveLength(1);
    expect(first.mine[0]).toMatchObject({
      coachName: "coach",
      groupName: "Poissons",
      coachLocked: false,
      swimmerCount: 2,
      presentCount: 0,
    });
    expect(first.mine[0].availableActions).toEqual(["release", "writeAttendance", "cancel"]);
    expect(first.available[0].availableActions).toEqual(["claim"]);
    expect(first.others[0]).toMatchObject({
      coachName: "coach2",
      coachLocked: true,
      availableActions: [],
    });

    await put(
      w.app,
      `/api/sessions/${first.mine[0].id}/attendance`,
      { entries: [w.entry(a), w.entry(b, "absent")] },
      w.coachCookie,
    );
    await post(w.app, `/api/sessions/${first.available[0].id}/claim`, undefined, w.coach2Cookie);

    const again = body(await get(w.app, "/api/today", w.coachCookie)); // idempotent: no duplicated sessions
    expect(again.mine[0]).toMatchObject({ presentCount: 1, markedCount: 2, swimmerCount: 2 });
    expect(again.available).toEqual([]);
    expect(again.others).toHaveLength(2);
    expect(
      again.others.find((s: { startTime: string }) => s.startTime === "09:00").availableActions,
    ).toEqual(["takeover"]);

    const admin = body(await get(w.app, "/api/today", w.adminCookie));
    expect(
      admin.others.find((s: { startTime: string }) => s.startTime === "10:00").availableActions,
    ).toEqual(["takeover", "writeAttendance", "cancel"]);
  });

  it("leaves cancelled sessions out", async () => {
    const w = await world();
    w.addSession(0, { coachId: w.coach.id, status: "cancelled" });
    const res = body(await get(w.app, "/api/today", w.coachCookie));
    expect([res.mine, res.available, res.others]).toEqual([[], [], []]);
  });
});

it("réserve les affectations échues au bureau et journalise horaires et pointages", async () => {
  const w = await world();
  try {
    const { app, coachCookie: c, coach2Cookie: d, adminCookie: admin } = w;
    const expired = "/api/sessions/" + w.addSession(-1, { coachId: w.coach.id });
    const done = "/api/sessions/" + w.addSession(1, { coachId: w.coach.id, status: "done" });
    for (const path of [expired, done]) {
      expect(code(await post(app, path + "/takeover", {}, d))).toBe("SESSION_LOCKED");
      expect(code(await post(app, path + "/release", {}, c))).toBe("SESSION_LOCKED");
      expect(code(await post(app, path + "/cancel", {}, c))).toBe("SESSION_LOCKED");
      expect(code(await patch(app, path, { endTime: "19:00" }, c))).toBe("SESSION_LOCKED");
    }
    expect(code(await post(app, "/api/sessions/" + w.addSession(-1) + "/claim", {}, c))).toBe(
      "SESSION_LOCKED",
    );
    expect(code(await patch(app, done, { status: "planned" }, c))).toBe("SESSION_LOCKED");
    expect(
      (await patch(app, expired, { endTime: "12:00", notes: "ne pas journaliser" }, admin))
        .statusCode,
    ).toBe(200);
    const update = w.audits("session.update")[0]!.payloadJson!;
    expect(JSON.parse(update)).toMatchObject({
      before: { endTime: "11:00" },
      after: { endTime: "12:00" },
    });
    expect(update).not.toContain("ne pas journaliser");
    const next = "/api/sessions/" + w.addSession(1, { coachId: w.coach.id });
    const entries = [w.entry(w.addSwimmer("Ana"))];
    expect((await put(app, next + "/attendance", { entries }, c)).statusCode).toBe(200);
    expect(code(await post(app, next + "/cancel", {}, c))).toBe("SESSION_LOCKED");
    expect(w.audits("attendance.replace")).toHaveLength(1);
    const old = "/api/sessions/" + w.addSession(-8, { coachId: w.coach.id }) + "/attendance";
    expect(code(await put(app, old, { entries }, c))).toBe("SESSION_LOCKED");
    expect((await put(app, old, { entries }, admin)).statusCode).toBe(200);
    const create = {
      id: uuidv7(),
      groupId: w.groupId,
      date: addDays(w.today, -1),
      startTime: "08:00",
      endTime: "09:00",
    };
    expect((await post(app, "/api/sessions", create, c)).statusCode).toBe(403);
    expect((await post(app, "/api/sessions", create, admin)).statusCode).toBe(201);
  } finally {
    await w.app.close();
  }
});
