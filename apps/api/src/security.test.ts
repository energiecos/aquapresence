// Security rules checked on the whole API: every route is closed by default, every sync mutation type
// honours the assignment rules, and the request limits hold (docs/DEVELOPPEUR.md).
import { addDays, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { attendance, seasons, sessions } from "./db/schema.js";
import { addUser, adminWorld, get, login, memDb, PASSWORD, post } from "./test-utils.js";

describe("every route", () => {
  // Read from the server itself: a route added tomorrow is covered without touching this test.
  const PUBLIC = [
    "GET /api/health",
    "POST /api/auth/login",
    "POST /api/auth/logout",
    "GET /api/auth/device", // a lost browser asks what to erase, with its own cookie
    "POST /api/auth/device/erased",
    "GET /api/calendar/feed/:token", // the unguessable token is the key
  ];
  async function calls(prefix: string, asCoach = false) {
    const routes: { method: "GET"; url: string }[] = [];
    const w = await adminWorld((app) =>
      app.addHook("onRoute", (r) => {
        for (const method of [r.method].flat())
          if (method !== "HEAD" && r.url.startsWith(prefix))
            routes.push({ method: method as "GET", url: r.url });
      }),
    );
    const answers = [];
    for (const { method, url } of routes) {
      const res = await w.app.inject({
        method,
        url: url.replace(/:\w+/g, uuidv7()),
        headers: {
          "x-requested-with": "t",
          ...(url.endsWith("/restore-pc") && { "content-type": "application/x-aquapresence" }),
          ...(asCoach && { cookie: w.coachCookie }),
        },
      });
      answers.push({ route: method + " " + url, status: res.statusCode });
    }
    return answers;
  }

  it("answers 401 to an anonymous caller, except the public ones", async () => {
    const answers = await calls("/api/");
    expect(answers.length).toBeGreaterThan(140);
    expect(
      answers.filter((a) => a.status !== 401 && !PUBLIC.includes(a.route)).map((a) => a.route),
    ).toEqual([]);
  });

  it("answers 403 to a coach under /api/admin", async () => {
    const admin = await calls("/api/admin", true); // not /auth: signing out would end the session
    expect(admin.length).toBeGreaterThan(70);
    expect(admin.filter((a) => a.status !== 403)).toEqual([]);
  });
});

describe("request limits", () => {
  it("a flood on one account does not keep the others from signing in", async () => {
    const { app, db } = await adminWorld();
    await post(app, "/api/auth/login", { username: "coach2", password: "faux" });
    // Straight to the state after twenty failures: each further attempt now waits 800 ms.
    db.$client.prepare("UPDATE login_throttle SET count=20 WHERE key LIKE 'acct:%'").run();
    let pending = 4;
    const flood = [1, 2, 3, 4].map((i) =>
      app
        .inject({
          method: "POST",
          url: "/api/auth/login",
          remoteAddress: "10.0.1." + i,
          payload: { username: "coach2", password: "faux" },
          headers: { "x-requested-with": "t" },
        })
        .finally(() => pending--),
    );
    await new Promise((r) => setTimeout(r, 100));
    db.$client.prepare("DELETE FROM login_throttle").run(); // the admin's own counters start clean
    const res = await post(app, "/api/auth/login", { username: "admin", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(pending).toBe(4); // still held back by their own delay
    await Promise.all(flood);
  });

  it("the strict limit of the exports is not replaced by the general one", async () => {
    const { app, coachCookie, today } = await adminWorld();
    const url = `/api/exports?format=csv&from=${today}&to=${today}`;
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await get(app, url, coachCookie)).statusCode);
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
  });

  it("refused callers do not use up the manual copies of the administrators", async () => {
    const { app, coachCookie } = await adminWorld();
    const run = () => post(app, "/api/admin/backup-schedule/run", {}, coachCookie);
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await run()).statusCode);
    expect(statuses).toEqual(Array(6).fill(403));
  });

  it("printed documents are limited", async () => {
    const { app, coachCookie, addSession, coach } = await adminWorld();
    const url = `/api/sessions/${addSession(0, { coachId: coach.id })}/sheet.pdf`;
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await get(app, url, coachCookie)).statusCode);
    expect(statuses).toEqual([...Array(30).fill(200), 429]);
  });

  it("one account cannot exceed the general ceiling; the others are not affected", async () => {
    const { app, coachCookie, adminCookie } = await adminWorld();
    const me = (cookie: string) => get(app, "/api/auth/me", cookie);
    for (let i = 0; i < 2000; i++) await me(coachCookie);
    expect((await me(coachCookie)).statusCode).toBe(429);
    expect((await me(adminCookie)).statusCode).toBe(200);
  });
});

describe("/sync/push: the rules hold for every mutation type", () => {
  const mut = (type: string, payload: object) => ({
    id: uuidv7(),
    type,
    payload,
    clientUpdatedAt: new Date().toISOString(),
  });
  /** Every write a coach can enqueue on an existing session. */
  const onSession = (sessionId: string, swimmerId: string) => [
    mut("session.claim", { sessionId }),
    mut("session.takeover", { sessionId }),
    mut("session.release", { sessionId }),
    mut("session.cancel", { sessionId }),
    mut("session.update", { sessionId, notes: "x" }),
    mut("attendance.upsert", { sessionId, entries: [{ swimmerId, status: "present" }] }),
  ];

  async function world() {
    const w = await adminWorld();
    const coach2Cookie = await login(w.app, "coach2");
    const swimmerId = uuidv7();
    const { swimmers } = await import("./db/schema.js");
    const ts = new Date().toISOString();
    w.db
      .insert(swimmers)
      .values({
        id: swimmerId,
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    const push = async (cookie: string, mutations: object[]) =>
      (await post(w.app, "/api/sync/push", { mutations }, cookie)).json() as {
        applied: string[];
        rejected: { code: string }[];
      };
    const row = (id: string) => w.db.select().from(sessions).where(eq(sessions.id, id)).get()!;
    const rows = (id: string) =>
      w.db.select().from(attendance).where(eq(attendance.sessionId, id)).all().length;
    return { ...w, coach2Cookie, swimmerId, push, row, rows };
  }

  const NOT_CLAIM = (m: { type: string }) =>
    !["session.claim", "session.takeover"].includes(m.type);

  it("a coach who is not responsible changes nothing on a session held by a colleague", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const before = w.row(s);
    const out = await w.push(w.coach2Cookie, onSession(s, w.swimmerId).filter(NOT_CLAIM));
    expect(out.applied).toEqual([]);
    expect(out.rejected.map((r) => r.code)).toEqual(Array(4).fill("NOT_SESSION_COACH"));
    expect(w.row(s)).toEqual(before);
    expect(w.rows(s)).toBe(0);
    // claim on a held session: TAKEN, and the rest of the batch cascades
    const claim = await w.push(w.coach2Cookie, onSession(s, w.swimmerId));
    expect(claim.rejected.map((r) => r.code)).toEqual(Array(6).fill("SESSION_TAKEN"));
    expect(w.row(s)).toEqual(before);
  });

  it("a locked session accepts no takeover, release, cancel, update or roll call from a coach", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id, coachLocked: true });
    const out = await w.push(
      w.coach2Cookie,
      onSession(s, w.swimmerId).filter((m) => m.type !== "session.claim"),
    );
    expect(out.applied).toEqual([]);
    expect(w.row(s).coachId).toBe(w.coach.id);
    // the locked coach himself cannot release or cancel either
    const own = await w.push(w.coachCookie, [
      mut("session.release", { sessionId: s }),
      mut("session.cancel", { sessionId: s }),
    ]);
    expect(own.rejected.map((r) => r.code)).toEqual(["SESSION_LOCKED", "SESSION_LOCKED"]);
    expect(w.row(s).coachId).toBe(w.coach.id);
    expect(w.row(s).status).toBe("planned");
  });

  it("a free session accepts no release, update or roll call, from a coach or the admin", async () => {
    const w = await world();
    const s = w.addSession(1);
    for (const cookie of [w.coach2Cookie, w.adminCookie]) {
      const writes = onSession(s, w.swimmerId).filter(
        (m) => NOT_CLAIM(m) && m.type !== "session.cancel", // the admin may cancel any session
      );
      const out = await w.push(cookie, writes);
      expect(out.applied).toEqual([]);
      expect(out.rejected.every((r) => r.code === "SESSION_UNASSIGNED")).toBe(true);
    }
    // a coach cannot cancel a free session either
    const cancel = await w.push(w.coach2Cookie, [mut("session.cancel", { sessionId: s })]);
    expect(cancel.rejected[0]!.code).toBe("SESSION_UNASSIGNED");
  });

  it("a closed season refuses every session write, the admin included", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    for (const cookie of [w.coachCookie, w.adminCookie]) {
      const out = await w.push(cookie, onSession(s, w.swimmerId));
      expect(out.applied).toEqual([]);
      expect(out.rejected.every((r) => r.code === "SEASON_CLOSED")).toBe(true);
    }
    const create = mut("session.create", {
      id: uuidv7(),
      groupId: w.groupId,
      date: w.today,
      startTime: "08:00",
      endTime: "09:00",
    });
    expect((await w.push(w.coachCookie, [create])).rejected[0]!.code).toBe("SEASON_CLOSED");
  });

  it("a payload cannot smuggle fields past the schema (coachId, status, deletedAt…)", async () => {
    const w = await world();
    const id = uuidv7();
    const out = await w.push(w.coachCookie, [
      mut("session.create", {
        id,
        groupId: w.groupId,
        date: addDays(w.today, 1),
        startTime: "08:00",
        endTime: "09:00",
        coachId: w.coach2.id,
        coachLocked: true,
        status: "done",
        seasonId: uuidv7(),
        deletedAt: "2020-01-01T00:00:00.000Z",
      }),
    ]);
    expect(out.applied).toHaveLength(1);
    const created = w.row(id);
    expect([created.coachId, created.coachLocked, created.status, created.deletedAt]).toEqual([
      w.coach.id,
      false,
      "planned",
      null,
    ]);
    expect(created.seasonId).toBe(w.seasonId);
  });
});

describe("login rate-limit behind the DSM reverse proxy", () => {
  it("cannot be dodged by sending a different X-Forwarded-For each time", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const db = memDb();
      const app = buildApp(db);
      await addUser(db, "coach");
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { username: "coach", password: `${PASSWORD}-wrong` },
          // nginx appends the real client address to what the client sent
          headers: { "x-requested-with": "t", "x-forwarded-for": `10.0.0.${i}, 203.0.113.9` },
        });
        statuses.push(res.statusCode);
      }
      expect(statuses.slice(0, 5)).toEqual(Array(5).fill(401));
      expect(statuses.slice(5)).toEqual([429, 429]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
