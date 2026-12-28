import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { uuidv7 } from "@aquapresence/shared";
import {
  attendance,
  auditLog,
  groups,
  sessions,
  slots,
  swimmers,
  watchSettings,
} from "../db/schema.js";
import { adminWorld, get, patch, post } from "../test-utils.js";

type World = Awaited<ReturnType<typeof adminWorld>>;
const row = (w: World, id: string) =>
  w.db.select().from(sessions).where(eq(sessions.id, id)).get()!;

it("gives several sessions to one coach, all or nothing, and names the refused one", async () => {
  const w = await adminWorld();
  try {
    const now = new Date().toISOString();
    const elsewhere = uuidv7();
    w.db
      .insert(groups)
      .values({
        id: elsewhere,
        name: "Autres",
        coachIds: [],
        color: "#0088ff",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const a = w.addSession(1);
    const b = w.addSession(2, { coachId: w.coach2.id });
    const foreign = w.addSession(3, { groupId: elsewhere });
    const cancelled = w.addSession(4, { status: "cancelled" });
    const assign = (ids: string[], coachId: string | null, locked = true, cookie = w.adminCookie) =>
      post(w.app, "/api/admin/sessions/assign", { ids, coachId, locked }, cookie);

    for (const other of [foreign, cancelled]) {
      const refused = await assign([a, b, other], w.coach.id);
      expect(refused.statusCode).toBeGreaterThanOrEqual(400);
      const day = row(w, other).date.split("-").reverse().join("/");
      expect(refused.json().error.message).toContain("Séance du " + day);
      expect(row(w, a).coachId).toBeNull();
    }
    expect((await assign([a], w.coach.id, true, w.coachCookie)).statusCode).toBe(403);
    expect((await assign([a, a], w.coach.id)).statusCode).toBe(400);

    expect((await assign([a, b], w.coach.id)).json()).toEqual({ count: 2 });
    for (const id of [a, b])
      expect(row(w, id)).toMatchObject({ coachId: w.coach.id, coachLocked: true });
    expect((await assign([a, b], w.coach.id)).json()).toEqual({ count: 0 }); // already so
    expect((await assign([a, b], null, false)).json()).toEqual({ count: 2 });
    expect(row(w, a)).toMatchObject({ coachId: null, coachLocked: false });
    const log = w.db.select().from(auditLog).where(eq(auditLog.action, "session.assign")).all();
    expect(log).toHaveLength(4);
  } finally {
    await w.app.close();
  }
});

it("creates the same slot on several days, all or nothing", async () => {
  const w = await adminWorld();
  try {
    const url = `/api/admin/groups/${w.groupId}/slots`;
    const body = { weekday: 1, startTime: "18:00", endTime: "19:00", defaultCoachId: w.coach.id };
    const list = () =>
      w.db
        .select()
        .from(slots)
        .all()
        .map((s) => [s.weekday, s.startTime, s.defaultCoachId]);
    expect((await post(w.app, url, { ...body, alsoOn: [1] }, w.adminCookie)).statusCode).toBe(400);
    expect((await post(w.app, url, { ...body, alsoOn: [8] }, w.adminCookie)).statusCode).toBe(400);
    expect(list()).toEqual([]);
    expect((await post(w.app, url, { ...body, alsoOn: [3, 5] }, w.adminCookie)).statusCode).toBe(
      201,
    );
    expect(list()).toEqual([1, 3, 5].map((day) => [day, "18:00", w.coach.id]));
    // The former body still works, and an edit never carries the other days.
    expect((await post(w.app, url, { ...body, weekday: 6 }, w.adminCookie)).statusCode).toBe(201);
    expect(list()).toHaveLength(4);
  } finally {
    await w.app.close();
  }
});

it("undoes a first mark, but neither a newer one nor a finished call", async () => {
  const w = await adminWorld();
  try {
    const now = new Date().toISOString();
    const [one, two] = [uuidv7(), uuidv7()];
    w.db
      .insert(swimmers)
      .values(
        [one, two].map((id) => ({
          id,
          groupId: w.groupId,
          firstName: "A",
          lastName: "B",
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();
    const sessionId = w.addSession(0, { coachId: w.coach.id, endTime: "23:59" });
    const push = async (type: string, payload: object, at = new Date(), cookie = w.coachCookie) => {
      const id = uuidv7();
      const res = await post(
        w.app,
        "/api/sync/push",
        { mutations: [{ id, type, payload, clientUpdatedAt: at.toISOString() }] },
        cookie,
      );
      return res.json().rejected[0]?.code ?? "applied";
    };
    const mark = (ids: string[]) =>
      push("attendance.upsert", {
        sessionId,
        entries: ids.map((swimmerId) => ({ swimmerId, status: "present" })),
      });
    const left = () =>
      w.db
        .select()
        .from(attendance)
        .where(eq(attendance.sessionId, sessionId))
        .all()
        .map((m) => m.swimmerId);

    await mark([one, two]);
    const since = new Date().toISOString();
    const old = new Date(Date.now() - 60_000);
    expect(await push("attendance.clear", { sessionId, swimmerIds: [one] }, old)).toBe("applied");
    expect(left()).toHaveLength(2);
    expect(await push("attendance.clear", { sessionId, swimmerIds: [one] })).toBe("applied");
    expect(left()).toEqual([two]);
    // Other phones get the whole sheet again, without the mark.
    const delta = await get(w.app, "/api/sync/bootstrap?since=" + since, w.coachCookie);
    expect(delta.json().attendance).toMatchObject([{ swimmerId: two }]);

    await mark([one]);
    expect((await push("session.update", { sessionId, status: "done" })) as string).toBe("applied");
    expect(await push("attendance.clear", { sessionId, swimmerIds: [one] })).toBe(
      "VALIDATION_ERROR",
    );
    expect(left()).toHaveLength(2);
    // Someone else's session stays out of reach.
    const theirs = w.addSession(0, { coachId: w.coach2.id, startTime: "12:00", endTime: "23:59" });
    expect(await push("attendance.clear", { sessionId: theirs, swimmerIds: [one] })).toBe(
      "NOT_SESSION_COACH",
    );
  } finally {
    await w.app.close();
  }
});

it("edits one session's time and place, tells phones the absence rule and links missing calls", async () => {
  const w = await adminWorld();
  try {
    const id = w.addSession(1, { coachId: w.coach.id });
    const missing = w.addSession(-2, { coachId: w.coach.id });
    const edit = (body: object) => patch(w.app, "/api/sessions/" + id, body, w.adminCookie);
    expect((await edit({ startTime: "12:00", endTime: "11:30" })).statusCode).toBe(400);
    const res = await edit({ startTime: "10:30", location: "Bassin 2", notes: "Palmes" });
    expect(res.statusCode, res.body).toBe(200);
    expect(row(w, id)).toMatchObject({
      startTime: "10:30",
      endTime: "11:00",
      location: "Bassin 2",
      notes: "Palmes",
      coachId: w.coach.id,
    });
    expect(
      w.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, "session.update"), eq(auditLog.entityId, id)))
        .all(),
    ).toHaveLength(1);

    // Nobody has taken it yet: the office plans it all the same, a coach does not.
    const free = "/api/sessions/" + w.addSession(1, { startTime: "15:00", endTime: "16:00" });
    const later = { endTime: "16:30" };
    expect((await patch(w.app, free, later, w.coachCookie)).json().error.code).toBe(
      "SESSION_UNASSIGNED",
    );
    expect((await patch(w.app, free, later, w.adminCookie)).statusCode).toBe(200);
    expect((await patch(w.app, free, { status: "done" }, w.adminCookie)).json().error.code).toBe(
      "SESSION_UNASSIGNED",
    );
    const off = "/api/sessions/" + w.addSession(1, { status: "cancelled" });
    expect((await patch(w.app, off, later, w.adminCookie)).json().error.code).toBe(
      "SESSION_CANCELLED",
    );

    const absences = async () =>
      (await get(w.app, "/api/sync/bootstrap", w.coachCookie)).json().absences;
    expect(await absences()).toEqual({ consecutive: 3, excuses: "ignore" });
    const rules = {
      consecutive: 2,
      low: 50,
      days: 30,
      drop: 25,
      period: 5,
      minimum: 3,
      excuses: "absence",
    };
    w.db
      .insert(watchSettings)
      .values({ id: 1, payload: JSON.stringify(rules), revision: uuidv7() })
      .run();
    expect(await absences()).toEqual({ consecutive: 2, excuses: "absence" });

    const board = (await get(w.app, "/api/admin/overview", w.adminCookie)).json();
    expect(board.missingRollCalls.items).toMatchObject([{ id: missing, groupId: w.groupId }]);
  } finally {
    await w.app.close();
  }
});
