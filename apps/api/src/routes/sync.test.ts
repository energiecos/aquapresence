import { addDays, uuidv7, type PushResult } from "@aquapresence/shared";
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  attendance,
  auditLog,
  groups,
  processedMutations,
  seasons,
  sessions,
  swimmers,
} from "../db/schema.js";
import { bootstrap, purgeProcessedMutations } from "../services/sync.js";
import { adminWorld, get, login, post, put } from "../test-utils.js";

const OLD = "2020-01-01T00:00:00.000Z";
const body = (res: { body: string }) => JSON.parse(res.body);
const mut = (type: string, payload: object, clientUpdatedAt = new Date().toISOString()) => ({
  id: uuidv7(),
  type,
  payload,
  clientUpdatedAt,
});

async function world() {
  const w = await adminWorld();
  const coach2Cookie = await login(w.app, "coach2");
  const push = async (cookie: string, mutations: object[]): Promise<PushResult> => {
    const res = await post(w.app, "/api/sync/push", { mutations }, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return body(res);
  };
  const addSwimmer = () => {
    const id = uuidv7();
    w.db
      .insert(swimmers)
      .values({
        id,
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        createdAt: OLD,
        updatedAt: OLD,
      })
      .run();
    return id;
  };
  const marks = (sessionId: string) =>
    w.db.select().from(attendance).where(eq(attendance.sessionId, sessionId)).all();
  const rows = (
    table: typeof sessions | typeof swimmers | typeof auditLog | typeof processedMutations,
  ) => w.db.select({ n: count() }).from(table).get()!.n;
  const upsert = (sessionId: string, swimmerId: string, status = "present", at?: string) =>
    mut("attendance.upsert", { sessionId, entries: [{ swimmerId, status }] }, at);
  return { ...w, coach2Cookie, push, addSwimmer, marks, rows, upsert };
}

describe("POST /sync/push", () => {
  it("rejects a stale tab's queue if a different account now holds the cookie", async () => {
    const w = await world();
    const res = await w.app.inject({
      method: "POST",
      url: "/api/sync/push",
      headers: {
        cookie: w.adminCookie,
        "x-sync-owner": uuidv7(),
        "x-requested-with": "aquapresence",
      },
      payload: { mutations: [mut("session.claim", { sessionId: w.addSession(1) })] },
    });
    expect(res.statusCode).toBe(409);
    expect(w.rows(processedMutations)).toBe(0);
  });
  it("replaying the same batch creates no duplicate and answers the same", async () => {
    const w = await world();
    const free = w.addSession(1);
    const swimmerId = uuidv7();
    const sessionId = uuidv7();
    const batch = [
      mut("swimmer.create", { id: swimmerId, groupId: w.groupId, firstName: "Léa", lastName: "M" }),
      mut("session.create", {
        id: sessionId,
        groupId: w.groupId,
        date: addDays(w.today, 1),
        startTime: "19:00",
        endTime: "20:00",
      }),
      w.upsert(sessionId, swimmerId),
      mut("session.claim", { sessionId: free }),
      mut("session.release", { sessionId: w.addSession(2) }), // rejected: SESSION_UNASSIGNED
    ];
    const first = await w.push(w.coachCookie, batch);
    expect(first.applied).toEqual(batch.slice(0, 4).map((m) => m.id));
    expect(first.rejected).toMatchObject([{ id: batch[4]!.id, code: "SESSION_UNASSIGNED" }]);
    const before = [
      w.rows(sessions),
      w.rows(swimmers),
      w.rows(auditLog),
      w.rows(processedMutations),
    ];

    expect(await w.push(w.coachCookie, batch)).toEqual(first);
    expect([
      w.rows(sessions),
      w.rows(swimmers),
      w.rows(auditLog),
      w.rows(processedMutations),
    ]).toEqual(before);
    expect(w.marks(sessionId)).toHaveLength(1);
  });

  it("two coaches claimed offline: first arrived wins, the second gets SESSION_TAKEN and its roll call cascades", async () => {
    const w = await world();
    const s = w.addSession(1);
    const other = w.addSession(1, { coachId: w.coach2.id });
    const [a, b] = [w.addSwimmer(), w.addSwimmer()];

    const first = await w.push(w.coachCookie, [
      mut("session.claim", { sessionId: s }),
      w.upsert(s, a),
    ]);
    expect(first.rejected).toEqual([]);

    const late = [
      mut("session.claim", { sessionId: s }),
      w.upsert(s, a, "absent"),
      w.upsert(other, b), // another session: not part of the cascade
      w.upsert(s, b),
    ];
    const second = await w.push(w.coach2Cookie, late);
    const serverState = { coachId: w.coach.id, coachName: "coach", locked: false };
    expect(second.applied).toEqual([late[2]!.id]);
    expect(second.rejected).toEqual(
      [late[0], late[1], late[3]].map((m) => ({
        id: m!.id,
        code: "SESSION_TAKEN",
        message: "Cette séance est déjà prise en charge.",
        serverState,
      })),
    );
    expect(w.marks(s).map((r) => [r.swimmerId, r.status])).toEqual([[a, "present"]]);
    expect(w.db.select().from(sessions).where(eq(sessions.id, s)).get()!.coachId).toBe(w.coach.id);
    // replay after the fact: same rejections, still nothing written
    expect(await w.push(w.coach2Cookie, late)).toEqual(second);
  });

  it("keeps an elapsed session with its original coach even if a takeover was queued offline", async () => {
    const w = await world();
    const sessionId = w.addSession(-1, { coachId: w.coach.id });
    const res = await w.push(w.coach2Cookie, [
      mut("session.takeover", { sessionId }),
      w.upsert(sessionId, w.addSwimmer()),
    ]);
    expect(res.rejected.map((r) => r.code)).toEqual(["SESSION_LOCKED", "SESSION_LOCKED"]);
    expect(w.marks(sessionId)).toHaveLength(0);
    expect(w.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!.coachId).toBe(
      w.coach.id,
    );
  });

  it("takeover then roll call in the same batch is accepted when not locked", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id });
    const a = w.addSwimmer();
    const res = await w.push(w.coach2Cookie, [
      mut("session.takeover", { sessionId: s }),
      w.upsert(s, a),
    ]);
    expect(res.rejected).toEqual([]);
    expect(w.marks(s)).toMatchObject([{ swimmerId: a, updatedBy: w.coach2.id }]);
    const audit = w.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "session.takeover"))
      .get()!;
    expect(JSON.parse(audit.payloadJson!)).toEqual({ from: w.coach.id, to: w.coach2.id });
  });

  it("session imposed and locked by the admin meanwhile: correct rejections", async () => {
    const w = await world();
    const s = w.addSession(0, { coachId: w.coach.id });
    const freeLocked = w.addSession(1);
    const a = w.addSwimmer();
    for (const [id, coachId] of [
      [s, w.coach2.id],
      [freeLocked, null],
    ] as const) {
      const res = await post(
        w.app,
        `/api/admin/sessions/${id}/assign`,
        { coachId, locked: true },
        w.adminCookie,
      );
      expect(res.statusCode).toBe(200);
    }
    const batch = [
      w.upsert(s, a),
      mut("session.takeover", { sessionId: s }),
      w.upsert(s, a, "absent"),
      mut("session.claim", { sessionId: freeLocked }),
      mut("session.cancel", { sessionId: s }),
    ];
    const res = await w.push(w.coachCookie, batch);
    const imposed = { coachId: w.coach2.id, coachName: "coach2", locked: true };
    expect(res.applied).toEqual([]);
    expect(res.rejected.map((r) => [r.code, r.serverState])).toEqual([
      ["NOT_SESSION_COACH", imposed],
      ["SESSION_LOCKED", imposed],
      ["SESSION_LOCKED", imposed], // cascade of the refused takeover
      ["SESSION_LOCKED", { coachId: null, coachName: null, locked: true }],
      ["SESSION_LOCKED", imposed],
    ]);
    expect(w.marks(s)).toEqual([]);
    // the admin is always accepted
    expect((await w.push(w.adminCookie, [w.upsert(s, a)])).rejected).toEqual([]);
  });

  it("a closed season rejects session writes (no serverState), swimmers still sync", async () => {
    const w = await world();
    const s = w.addSession(0, { coachId: w.coach.id });
    const a = w.addSwimmer();
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    const res = await w.push(w.coachCookie, [
      w.upsert(s, a),
      mut("session.update", { sessionId: s, notes: "x" }),
      mut("session.create", {
        id: uuidv7(),
        groupId: w.groupId,
        date: w.today,
        startTime: "19:00",
        endTime: "20:00",
      }),
      mut("swimmer.update", { swimmerId: a, lastName: "Z" }),
    ]);
    expect(res.rejected.map((r) => [r.code, r.serverState])).toEqual([
      ["SEASON_CLOSED", undefined],
      ["SEASON_CLOSED", undefined],
      ["SEASON_CLOSED", undefined],
    ]);
    expect(res.applied).toHaveLength(1);
  });

  it("roll call: last write wins on clientUpdatedAt, a future clock is capped", async () => {
    const w = await world();
    const s = w.addSession(0, { coachId: w.coach.id });
    const a = w.addSwimmer();
    const t = (ms: number) => new Date(Date.now() + ms).toISOString();
    await w.push(w.coachCookie, [w.upsert(s, a, "absent", t(-1000))]);
    await w.push(w.coachCookie, [w.upsert(s, a, "excuse", t(-5000))]); // older: ignored, still "applied"
    expect(w.marks(s)[0]!.status).toBe("absent");
    await w.push(w.coachCookie, [w.upsert(s, a, "retard", t(86_400_000))]); // device a day ahead
    expect(w.marks(s)[0]!.updatedAt <= new Date().toISOString()).toBe(true);
    await w.push(w.coachCookie, [w.upsert(s, a, "present")]); // a normal later write still wins
    expect(w.marks(s)[0]!.status).toBe("present");
  });

  it("only starts marks for active group members, but permits corrections after a transfer or archival", async () => {
    const w = await world();
    const historical = w.addSession(0, { coachId: w.coach.id });
    const other = w.addSession(1, { coachId: w.coach.id });
    const moved = w.addSwimmer();
    const archived = w.addSwimmer();
    const newGroup = uuidv7();
    w.db
      .insert(groups)
      .values({
        id: newGroup,
        name: "Autre",
        color: "#2288bb",
        createdAt: OLD,
        updatedAt: OLD,
      })
      .run();
    const mark = (s: string, id: string) => w.push(w.coachCookie, [w.upsert(s, id, "absent")]);
    const replace = (s: string, ids: string[]) =>
      put(
        w.app,
        `/api/sessions/${s}/attendance`,
        { entries: ids.map((swimmerId) => ({ swimmerId, status: "present", updatedAt: OLD })) },
        w.coachCookie,
      );
    expect((await replace(historical, [moved, archived])).statusCode).toBe(200);
    w.db.update(swimmers).set({ groupId: newGroup }).where(eq(swimmers.id, moved)).run();
    w.db.update(swimmers).set({ archived: true }).where(eq(swimmers.id, archived)).run();
    for (const id of [moved, archived]) {
      expect((await replace(other, [id])).statusCode).toBe(400);
      expect((await mark(other, id)).rejected[0]?.code).toBe("VALIDATION_ERROR");
      expect((await mark(historical, id)).rejected).toEqual([]);
    }
    expect(w.marks(other)).toHaveLength(0);
    expect(w.marks(historical).map((m) => m.status)).toEqual(["absent", "absent"]);
    expect((await replace(historical, [moved, archived])).statusCode).toBe(200);
    expect(w.marks(historical).map((m) => m.status)).toEqual(["present", "present"]);
  });

  it("breaks millisecond ties in arrival order, ignores replay and caps future PUT timestamps", async () => {
    const w = await world();
    const s = w.addSession(0, { coachId: w.coach.id });
    const a = w.addSwimmer();
    const first = w.upsert(s, a, "absent", OLD);
    await w.push(w.coachCookie, [first, w.upsert(s, a, "present", OLD)]);
    await w.push(w.coachCookie, [first]);
    expect(w.marks(s)[0]!.status).toBe("present");
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const update = await put(
      w.app,
      `/api/sessions/${s}/attendance`,
      { entries: [{ swimmerId: a, status: "retard", updatedAt: future }] },
      w.coachCookie,
    );
    expect(update.statusCode).toBe(200);
    expect(w.marks(s)[0]!.updatedAt <= new Date().toISOString()).toBe(true);
    w.db.update(attendance).set({ updatedAt: future }).run(); // historical uncapped PUT
    await w.push(w.coachCookie, [w.upsert(s, a, "excuse")]);
    expect(w.marks(s)[0]!.status).toBe("excuse");
  });

  it("an invalid mutation is rejected alone; envelope limits; anonymous 401; foreign id", async () => {
    const w = await world();
    const s = w.addSession(0, { coachId: w.coach.id });
    const bad = { id: uuidv7(), type: "session.explode", payload: {}, clientUpdatedAt: OLD };
    const ok = mut("session.update", { sessionId: s, notes: "Bassin froid" });
    const res = await w.push(w.coachCookie, [bad, ok]);
    expect(res).toMatchObject({
      applied: [ok.id],
      rejected: [{ id: bad.id, code: "VALIDATION_ERROR" }],
    });

    const tooMany = Array.from({ length: 201 }, () => ok);
    expect(
      (await post(w.app, "/api/sync/push", { mutations: tooMany }, w.coachCookie)).statusCode,
    ).toBe(400);
    expect((await post(w.app, "/api/sync/push", { mutations: [ok] })).statusCode).toBe(401);
    expect((await get(w.app, "/api/sync/bootstrap")).statusCode).toBe(401);
    expect((await w.push(w.coach2Cookie, [ok])).rejected[0]!.code).toBe("CONFLICT");
  });
});

describe("GET /sync/bootstrap", () => {
  it("full: everything the client keeps; delta: a coach change, the roll call, sessions entering the window", async () => {
    const w = await world();
    const s = w.addSession(1, { coachId: w.coach.id, updatedAt: OLD });
    const untouched = w.addSession(2, { updatedAt: OLD });
    const outside = w.addSession(-31, { updatedAt: OLD });
    const a = w.addSwimmer();

    const full = body(await get(w.app, "/api/sync/bootstrap", w.coachCookie));
    expect(full.full).toBe(true);
    expect(full.coaches.map((c: { displayName: string }) => c.displayName).sort()).toEqual([
      "coach",
      "coach2",
    ]);
    expect(full.coaches[0].passwordHash).toBeUndefined();
    expect(full.seasons).toHaveLength(1);
    expect(full.groups).toHaveLength(1);
    expect(full.swimmers).toHaveLength(1);
    const ids = full.sessions.map((x: { id: string }) => x.id);
    expect(ids).toEqual(expect.arrayContaining([s, untouched]));
    expect(ids).not.toContain(outside);

    await post(
      w.app,
      `/api/admin/sessions/${s}/assign`,
      { coachId: w.coach2.id, locked: false },
      w.adminCookie,
    );
    const res = await get(w.app, `/api/sync/bootstrap?since=${full.serverTime}`, w.coachCookie);
    const delta = body(res);
    expect(delta.full).toBe(false);
    expect(delta.sessions.map((x: { id: string; coachId: string }) => [x.id, x.coachId])).toEqual([
      [s, w.coach2.id],
    ]);
    expect(delta.swimmers).toEqual([]);

    await w.push(await login(w.app, "coach2"), [w.upsert(s, a)]);
    const delta2 = body(
      await get(w.app, `/api/sync/bootstrap?since=${delta.serverTime}`, w.coachCookie),
    );
    expect(delta2.sessions.map((x: { id: string }) => x.id)).toEqual([s]);
    expect(delta2.attendance).toMatchObject([{ sessionId: s, swimmerId: a }]);

    // a swimmer created since comes back in the delta
    await post(
      w.app,
      "/api/swimmers",
      { id: uuidv7(), groupId: w.groupId, firstName: "N", lastName: "N" },
      w.coachCookie,
    );
    expect(
      body(await get(w.app, `/api/sync/bootstrap?since=${delta2.serverTime}`, w.coachCookie))
        .swimmers,
    ).toHaveLength(1);
  });

  it("a delta brings the sessions that entered the window since `since`, even unchanged", async () => {
    const w = await world();
    w.db.update(groups).set({ updatedAt: OLD }).run();
    const entered = w.addSession(7, { updatedAt: OLD });
    const known = w.addSession(1, { updatedAt: OLD });
    const threeDaysAgo = new Date(Date.parse(`${addDays(w.today, -3)}T12:00:00Z`)).toISOString();
    // An account changed since then would get everything again.
    const me = { ...w.coach, updatedAt: w.coach.createdAt.replace(/^\d{4}/, "2000") };
    const ids = bootstrap(w.db, me as never, threeDaysAgo).sessions.map((x) => x.id);
    expect(ids).toContain(entered);
    expect(ids).not.toContain(known);
  });

  it("rejects a malformed since", async () => {
    const w = await world();
    expect((await get(w.app, "/api/sync/bootstrap?since=hier", w.coachCookie)).statusCode).toBe(
      400,
    );
  });
});

it("revokes reads, mutations and offline conflict details even for a designated session coach", async () => {
  const w = await world();
  const sid = w.addSession(0, { coachId: w.coach.id });
  const swimmer = w.addSwimmer();
  const attempt = mut("session.claim", { sessionId: sid });
  expect((await w.push(w.coach2Cookie, [attempt])).rejected[0]?.serverState).toBeDefined();
  const read = async (url: string, cookie = w.coachCookie) => get(w.app, "/api/" + url, cookie);
  const initial = (await read("sync/bootstrap")).json();
  expect(initial.sessions).toHaveLength(1);
  w.db.update(groups).set({ coachIds: [], updatedAt: new Date().toISOString() }).run();
  const path = "sessions/" + sid + "/attendance";
  expect((await read(path)).statusCode).toBe(403);
  expect((await read(path, w.adminCookie)).statusCode).toBe(200);
  expect((await read("today")).json()).toEqual({ mine: [], others: [], available: [] });
  expect((await read("sync/bootstrap")).json()).toMatchObject({
    sessions: [],
    swimmers: [],
    groups: [],
    attendance: [],
    slots: [],
  });
  const delta = (await read("sync/bootstrap?since=" + initial.serverTime)).json();
  expect(delta).toMatchObject({ groupIds: [], sessions: [], swimmers: [], groups: [] });
  expect((await w.push(w.coach2Cookie, [attempt])).rejected[0]?.serverState).toBeUndefined();
  const changes = await w.push(w.coachCookie, [
    w.upsert(sid, swimmer),
    mut("session.release", { sessionId: sid }),
    mut("swimmer.update", { swimmerId: swimmer, lastName: "Autre" }),
  ]);
  expect(changes.rejected.map((r) => r.code)).toEqual(["FORBIDDEN", "FORBIDDEN", "FORBIDDEN"]);
  w.db
    .update(groups)
    .set({ coachIds: [w.coach2.id, w.coach.id], updatedAt: new Date().toISOString() })
    .run();
  expect((await read("sync/bootstrap?since=" + delta.serverTime)).json()).toMatchObject({
    full: true,
    sessions: [{ id: sid }],
    swimmers: [{ id: swimmer }],
  });
});

it("refuse aussi les reprises de séances terminées par synchronisation", async () => {
  const w = await world();
  try {
    const s = w.addSession(-1, { coachId: w.coach.id, status: "done" });
    const claim = mut("session.takeover", { sessionId: s });
    const result = await w.push(w.coach2Cookie, [claim]);
    expect(result.rejected[0]?.code).toBe("SESSION_LOCKED");
    expect(w.db.select().from(sessions).where(eq(sessions.id, s)).get()?.coachId).toBe(w.coach.id);
  } finally {
    await w.app.close();
  }
});

it("purges replay ids older than 90 days only (SEC-16)", async () => {
  const w = await adminWorld();
  try {
    const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    for (const days of [1, 89, 91, 400])
      w.db
        .insert(processedMutations)
        .values({ id: uuidv7(), userId: w.coach.id, result: "applied", processedAt: at(days) })
        .run();
    expect(purgeProcessedMutations(w.db)).toBe(2);
    expect(w.db.select().from(processedMutations).all()).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});
