import { addDays, isoWeekday, uuidv7 } from "@aquapresence/shared";
import { expect, it } from "vitest";
import { adminWorld, get, patch, post, put } from "../test-utils.js";
import { attendance, closures, sessions, swimmers } from "../db/schema.js";
import { ensureSessionsForRange } from "../services/sessionFactory.js";

it("manages team defaults, simultaneous groups and reversible overlapping closures", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, adminCookie: admin } = w;
    const team = { priority: 2, coachIds: [w.coach.id, w.coach2.id] };
    const first = "/api/admin/groups/" + groupId;
    expect((await patch(app, first, team, admin)).json().group).toMatchObject(team);
    const second = await post(
      app,
      "/api/admin/groups",
      { ...team, name: "Adultes", color: "#55aa22" },
      admin,
    );
    const tomorrow = addDays(w.today, 1);
    for (const id of [groupId, second.json().group.id]) {
      const r = await post(
        app,
        "/api/admin/groups/" + id + "/slots",
        {
          weekday: isoWeekday(tomorrow),
          startTime: "18:00",
          endTime: "19:00",
          location: "Bassin A",
        },
        admin,
      );
      expect(r.statusCode, r.body).toBe(201);
    }
    const generate = (d: string) => ensureSessionsForRange(db, d, d, w.admin.id);
    generate(tomorrow);
    const rows = () => db.select().from(sessions).all();
    expect(rows().filter((r) => r.date === tomorrow && r.coachId === w.coach.id)).toHaveLength(2);
    await patch(app, first, { coachIds: [w.coach2.id, w.coach.id] }, admin);
    expect(rows().find((r) => r.date === tomorrow && r.groupId === groupId)?.coachId).toBe(
      w.coach2.id,
    );
    const manual = w.addSession(1, {
      status: "cancelled",
      startTime: "18:30",
      endTime: "20:00",
      location: "Bassin A",
    });
    const path = "/api/admin/calendar/closures";
    const next = addDays(tomorrow, 7);
    const period = {
      reason: "Travaux",
      location: "bassin a",
      startDate: tomorrow,
      endDate: next,
      startTime: "18:30",
      endTime: "20:00",
    };
    expect((await post(app, path, period, w.coachCookie)).statusCode).toBe(403);
    const a = await post(app, path, period, admin);
    const b = await post(app, path, { ...period, location: "" }, admin);
    const cancelled = () => rows().filter((r) => r.date === tomorrow && r.facilityClosed);
    expect(cancelled()).toHaveLength(2);
    expect(generate(next)).toBe(0);
    for (const [i, res] of [a, b].entries()) {
      const result = await app.inject({
        method: "DELETE",
        url: path + "/" + res.json().id,
        headers: { cookie: admin, "x-requested-with": "test" },
      });
      expect(result.statusCode).toBe(200);
      expect(cancelled()).toHaveLength(i === 0 ? 2 : 0);
    }
    expect(rows().find((r) => r.id === manual)?.status).toBe("cancelled");
    expect(rows().filter((r) => r.date === tomorrow && r.status === "planned")).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});

it("blocks the roll call of a closed day, even started, and gives its marks back afterwards", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, adminCookie: admin, coachCookie: coach } = w;
    const swimmerId = uuidv7();
    const at = new Date().toISOString();
    db.insert(swimmers)
      .values({
        id: swimmerId,
        groupId,
        firstName: "Léo",
        lastName: "Test",
        createdAt: at,
        updatedAt: at,
      })
      .run();
    const add = (days: number, status: "planned" | "done" = "planned") => {
      const id = w.addSession(days, { status, coachId: w.coach.id });
      db.insert(attendance)
        .values({
          sessionId: id,
          swimmerId,
          status: "present",
          updatedAt: at,
          updatedBy: w.coach.id,
        })
        .run();
      return id;
    };
    const past = add(-1),
      started = add(0),
      done = add(0, "done"),
      empty = w.addSession(1, { coachId: w.coach.id });
    const status = (id: string) =>
      db
        .select()
        .from(sessions)
        .all()
        .find((s) => s.id === id)?.status;
    const period = {
      reason: "Panne de chauffage",
      location: "",
      startDate: addDays(w.today, -1),
      endDate: addDays(w.today, 1),
      startTime: "00:00",
      endTime: "24:00",
    };
    const closure = await post(app, "/api/admin/calendar/closures", period, admin);
    expect(closure.statusCode, closure.body).toBe(200);
    expect([past, started, done, empty].map(status)).toEqual([
      "planned", // swum before the closure was entered
      "cancelled",
      "done",
      "cancelled",
    ]);
    const call = (id: string, cookie: string) =>
      put(
        app,
        `/api/sessions/${id}/attendance`,
        { entries: [{ swimmerId, status: "absent", updatedAt: new Date().toISOString() }] },
        cookie,
      );
    for (const id of [started, empty])
      for (const cookie of [coach, admin])
        expect((await call(id, cookie)).json().error.code).toBe("SESSION_CANCELLED");
    await app.inject({
      method: "DELETE",
      url: "/api/admin/calendar/closures/" + closure.json().id,
      headers: { cookie: admin, "x-requested-with": "test" },
    });
    expect([started, empty].map(status)).toEqual(["planned", "planned"]);
    expect(
      db
        .select()
        .from(attendance)
        .all()
        .map((a) => a.status),
    ).toEqual(["present", "present", "present"]);
    expect((await call(started, coach)).statusCode).toBe(200);
  } finally {
    await w.app.close();
  }
});

it("limits messages to the chosen audience and exports an active roster for admins only", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, adminCookie: admin, coachCookie: coach } = w;
    const path = "/api/admin/calendar/notices";
    const notice = {
      title: "AG",
      message: "Invitation",
      level: "event",
      audience: "coach",
      enabled: true,
      starts: "2020-01-01T00:00",
      ends: "2090-01-01T00:00",
    };
    const r = await post(app, path, notice, admin);
    expect(r.statusCode, r.body).toBe(200);
    const read = async (cookie: string) => (await get(app, "/api/notices", cookie)).json().notices;
    expect(await read(admin)).toEqual([]);
    expect(await read(coach)).toHaveLength(1);
    await patch(app, path + "/" + r.json().id, { ...notice, enabled: false }, admin);
    expect(await read(coach)).toEqual([]);
    const now = new Date().toISOString();
    for (const archived of [false, true])
      db.insert(swimmers)
        .values({
          id: uuidv7(),
          groupId,
          archived,
          firstName: "Éloïse",
          lastName: "Martin",
          birthDate: "2015-03-01",
          createdAt: now,
          updatedAt: now,
        })
        .run();
    const url = "/api/admin/roster/export";
    expect((await post(app, url, {}, coach)).statusCode).toBe(403);
    const data = (await post(app, url, { groupId }, admin)).json();
    expect(data.count).toBe(1);
    expect(data.parts[0]).toContain("Martin;Éloïse;01/03/2015;Poissons");
  } finally {
    await w.app.close();
  }
});

it("refuses a one-off session during a closure, even without its place", async () => {
  const w = await adminWorld();
  try {
    const date = addDays(w.today, 2);
    const create = (cookie: string, location: string | null, startTime = "10:00") =>
      post(
        w.app,
        "/api/sessions",
        { id: uuidv7(), groupId: w.groupId, date, startTime, endTime: "23:00", location },
        cookie,
      );
    w.db
      .insert(closures)
      .values({
        id: uuidv7(),
        startDate: date,
        endDate: date,
        startTime: "00:00",
        endTime: "20:00",
        reason: "Vidange",
        location: "Piscine",
      })
      .run();
    for (const cookie of [w.coachCookie, w.adminCookie])
      for (const location of ["piscine", null])
        expect((await create(cookie, location)).statusCode).toBe(409);
    // A place nobody knows is not a way around for a coach; the office may name one.
    const invented = await create(w.coachCookie, "Ailleurs");
    expect(invented.statusCode).toBe(409);
    expect(invented.json().error.message).toMatch(/lieu connu/);
    expect((await create(w.adminCookie, "Ailleurs")).statusCode).toBe(201);
    // Once it is over, no question asked.
    expect((await create(w.coachCookie, null, "20:00")).statusCode).toBe(409); // same group, same time
    w.db.delete(sessions).run();
    expect((await create(w.coachCookie, null, "20:00")).statusCode).toBe(201);
  } finally {
    await w.app.close();
  }
});
