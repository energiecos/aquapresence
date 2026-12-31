import { it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { addDays, isoWeekday, uuidv7 } from "@aquapresence/shared";
import { adminWorld, get, post, patch, put } from "../test-utils.js";
import { groups, swimmers, attendance, enrollments, seasons, sessions } from "../db/schema.js";
import { stats, swimmerStats } from "../services/stats.js";
import { assertCallComplete } from "../services/attendance.js";
import { occupancy } from "../services/capacity.js";

async function setup() {
  const w = await adminWorld(),
    { app, db, groupId, today, adminCookie, seasonId } = w;
  const id = uuidv7(),
    other = uuidv7(),
    updatedAt = new Date().toISOString();
  db.insert(groups)
    .values({ id: other, name: "Secret", color: "#008811", createdAt: updatedAt, updatedAt })
    .run();
  const profile = {
    id,
    firstName: "Éva",
    lastName: "Roux",
    groupId,
    birthYear: 2010,
    birthDate: "2010-03-07",
    notes: "Locale",
    createdAt: updatedAt,
    updatedAt,
  };
  db.insert(swimmers).values(profile).run();
  const period = { seasonId, startDate: addDays(today, -1), endDate: addDays(today, 5) };
  const url = "/api/swimmers/" + id;
  const record = (cookie = adminCookie) => get(app, url + "/history", cookie);
  const save = (data: object, cookie = adminCookie) =>
    post(app, url + "/enrollments", { period, updatedAt, ...data }, cookie);
  const mark = (sessionId: string, swimmerId = id) =>
    db
      .insert(attendance)
      .values({ sessionId, swimmerId, status: "present", updatedBy: w.admin.id, updatedAt })
      .run();
  return { ...w, url, id, profile, period, record, other, save, mark, updatedAt };
}

it("shares identity only after an administrator confirms, scopes linked records and history, prevents overlap and stale edits", async () => {
  const w = await setup();
  try {
    const { db, app, save, period, other, record, coachCookie, adminCookie, id, url } = w;
    const extra = { groupId: other, period };
    expect((await save({ extra }, coachCookie)).statusCode).toBe(403);
    const result = await save({ extra });
    expect(result.statusCode, result.body).toBe(200);
    expect((await save({ extra })).statusCode).toBe(409);
    const all = (await record()).json();
    expect(all.memberships).toHaveLength(2);
    const second = all.memberships.find((m: { id: string }) => m.id !== id).id;
    expect((await save({ extra, updatedAt: all.updatedAt })).statusCode).toBe(409);
    expect(db.select().from(swimmers).all()).toHaveLength(2);
    w.mark(w.addSession(-1, { status: "done" }));
    w.mark(w.addSession(0, { groupId: other, status: "done" }), second);
    const coach = await record(coachCookie);
    expect(coach.json().history).toHaveLength(1);
    expect(coach.body).not.toContain("Secret");
    expect(coach.body).not.toContain("2010-03-07");
    expect((await record()).json().history).toHaveLength(2);
    expect((await get(app, "/api/swimmers/" + second + "/history", coachCookie)).statusCode).toBe(
      404,
    );
    const cache = (await get(app, "/api/sync/bootstrap", coachCookie)).json();
    expect(cache.swimmers).toHaveLength(1);
    expect(cache.swimmers[0]).toMatchObject({ period, birthDate: null });
    expect(cache.swimmers[0]).not.toHaveProperty("personId");
    expect((await patch(app, url, { firstName: "Test" }, coachCookie)).statusCode).toBe(403);
    expect((await patch(app, url, { groupId: other }, adminCookie)).statusCode).toBe(409);
    expect((await patch(app, url, { firstName: "Eva" }, adminCookie)).statusCode).toBe(200);
    expect(db.select().from(swimmers).where(eq(swimmers.id, second)).get()).toMatchObject({
      firstName: "Eva",
      notes: null,
    });
    const report = await get(app, "/api/admin/swimmers/enrollment-preview", adminCookie);
    expect(report.json()).toMatchObject({
      people: 1,
      enrollments: 2,
      unknownPeriods: 0,
      candidates: [],
    });
  } finally {
    await w.app.close();
  }
});

it("limits calls, completion, roster export and both individual denominators to the inclusive enrollment period", async () => {
  const w = await setup();
  try {
    const { db, app, id, save, coach, coachCookie, adminCookie, period, today } = w;
    const peer = uuidv7();
    db.insert(swimmers)
      .values({ ...w.profile, id: peer, firstName: "Test" })
      .run();
    expect((await save({})).statusCode).toBe(200);
    const previous = w.addSession(-2, { coachId: coach.id });
    const response = await put(
      app,
      "/api/sessions/" + previous + "/attendance",
      { entries: [{ swimmerId: id, status: "present", updatedAt: w.updatedAt }] },
      coachCookie,
    );
    expect(response.statusCode, response.body).toBe(400);
    w.mark(previous, peer);
    expect(() => assertCallComplete(db, previous, w.groupId)).not.toThrow();
    w.mark(w.addSession(-3, { status: "done" }), peer);
    w.mark(w.addSession(-1, { status: "done" }));
    const f = { from: addDays(today, -5), to: today };
    expect(swimmerStats(db, f).find((s) => s.swimmerId === id)).toMatchObject({
      sessions: 1,
      present: 1,
      rate: 1,
    });
    expect(stats(db, f, "month", id).map((s) => s.sessions)).toEqual([1]);
    const roster = async (asOf: string) =>
      (await post(app, "/api/admin/roster/export", { asOf }, adminCookie)).json().count;
    expect(await roster(period.endDate)).toBe(2);
    expect(await roster(addDays(period.endDate, 1))).toBe(1);
    const current = (await w.record()).json();
    expect(
      (await save({ updatedAt: current.updatedAt, period: { ...period, startDate: today } }))
        .statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("transfers and returns after a gap, allows next season after closure without changing the prior period", async () => {
  const w = await setup();
  try {
    const { period, today, record, save, db } = w;
    const prior = { ...period, endDate: today };
    const d = (i: number) => addDays(today, i);
    const onward = { ...period, startDate: d(1), endDate: d(4) };
    expect(
      (await save({ period: prior, extra: { groupId: w.other, period: onward } })).statusCode,
    ).toBe(200);
    const next = { ...period, startDate: d(5) };
    expect(
      (
        await save({
          period: prior,
          updatedAt: (await record()).json().updatedAt,
          extra: { groupId: w.groupId, period: next },
        })
      ).statusCode,
    ).toBe(200);
    db.update(seasons).set({ status: "closed" }).run();
    const seasonId = uuidv7();
    db.insert(seasons)
      .values({
        id: seasonId,
        label: "Prochaine",
        startDate: d(201),
        endDate: d(300),
        status: "planned",
      })
      .run();
    const updatedAt = (await record()).json().updatedAt;
    expect((await save({ period, updatedAt })).statusCode).toBe(409);
    const result = await save({
      period: prior,
      updatedAt,
      extra: { groupId: w.groupId, period: { seasonId, startDate: d(201), endDate: d(280) } },
    });
    expect(result.statusCode, result.body).toBe(200);
    expect((await record()).json().memberships).toHaveLength(4);
  } finally {
    await w.app.close();
  }
});

it("links a reviewed homonym only if dates agree, and rolls back a rejected link", async () => {
  const w = await setup();
  try {
    const id = uuidv7(),
      { db, period, other, updatedAt } = w;
    db.insert(swimmers)
      .values({ ...w.profile, id, groupId: other, birthDate: "2010-03-08" })
      .run();
    const extra = { period, groupId: other, existing: { id, updatedAt } };
    expect((await w.save({ extra })).statusCode).toBe(409);
    expect(db.select().from(enrollments).all()).toHaveLength(0);
    db.update(swimmers).set({ birthDate: null }).where(eq(swimmers.id, id)).run();
    expect((await w.save({ extra })).statusCode).toBe(200);
    expect(db.select().from(swimmers).all()).toHaveLength(2);
    expect(db.select().from(enrollments).all()).toHaveLength(2);
    const detach = { updatedAt: (await w.record()).json().updatedAt, confirm: "SEPARER" };
    expect((await post(w.app, w.url + "/separate", detach, w.coachCookie)).statusCode).toBe(403);
    expect((await post(w.app, w.url + "/separate", detach, w.adminCookie)).statusCode).toBe(200);
    expect((await w.record()).json().memberships).toHaveLength(1);
    expect((await post(w.app, w.url + "/separate", detach, w.adminCookie)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("links two independent dated profiles only after confirmation and preserves dates, marks and privacy", async () => {
  const w = await setup();
  try {
    const { db, period, other, updatedAt } = w;
    const id = uuidv7(),
      dates = { ...period, startDate: w.today };
    db.insert(swimmers)
      .values({ ...w.profile, id, groupId: other, notes: "Autre" })
      .run();
    db.insert(enrollments)
      .values({ ...dates, swimmerId: id, personId: uuidv7() })
      .run();
    w.mark(w.addSession(0, { groupId: other, status: "done" }), id);
    expect((await w.save({})).statusCode).toBe(200);
    const current = (await w.record()).json();
    expect(current.candidates[0].period).toEqual({ ...dates, days: null });
    expect((await w.record(w.coachCookie)).json().candidates).toEqual([]);
    const attach = (p: typeof dates, confirm: boolean) =>
      w.save({
        updatedAt: current.updatedAt,
        extra: {
          groupId: other,
          period: p,
          existing: { id, updatedAt, ...(confirm && { keepPeriod: true }) },
        },
      });
    expect((await attach(dates, false)).statusCode).toBe(409);
    expect((await attach(period, true)).statusCode).toBe(409);
    expect((await attach(dates, true)).statusCode).toBe(200);
    const r = (await w.record()).json();
    expect(r.memberships).toHaveLength(2);
    expect(r.history[0].present).toBe(1);
    expect(r.candidates).toHaveLength(0);
    expect(db.select().from(swimmers).where(eq(swimmers.id, id)).get()!.notes).toBe("Autre");
    expect(db.select().from(enrollments).where(eq(enrollments.swimmerId, id)).get()).toMatchObject(
      dates,
    );
    expect((await w.record(w.coachCookie)).json().history).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});
it("refuses to take a dated profile from another linked identity and blocks a same-group overlap", async () => {
  const w = await setup();
  try {
    const { db, period, groupId, other, updatedAt } = w;
    const id = uuidv7(),
      peer = uuidv7(),
      personId = uuidv7();
    db.insert(swimmers)
      .values([
        { ...w.profile, id },
        { ...w.profile, id: peer, groupId: other },
      ])
      .run();
    db.insert(enrollments)
      .values({ ...period, swimmerId: id, personId })
      .run();
    const extra = { period, groupId, existing: { id, updatedAt, keepPeriod: true } };
    expect((await w.save({ extra })).statusCode).toBe(409);
    db.insert(enrollments)
      .values({ ...period, swimmerId: peer, personId })
      .run();
    expect((await w.record()).json().candidates).toHaveLength(0);
    expect(
      (
        await w.save({
          extra: { ...extra, groupId: other, existing: { ...extra.existing, id: peer } },
        })
      ).statusCode,
    ).toBe(409);
    expect(db.select().from(enrollments).all()).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});

it("puts a swimmer on the list of another group on the chosen weekdays only", async () => {
  const w = await setup();
  try {
    const { db, app, id, save, other, period, today, adminCookie } = w;
    const day = isoWeekday(today);
    const before = isoWeekday(addDays(today, -1));
    const coachId = w.admin.id;
    // Fridays with the other group, the other days at home.
    const mine = { ...period, days: [before] };
    const extra = { groupId: other, period: { ...period, days: [day] } };
    expect((await save({ period: { ...period, days: [] } })).statusCode).toBe(400);
    expect((await save({ period: { ...period, days: [8] } })).statusCode).toBe(400);
    const saved = await save({ period: mine, extra });
    expect(saved.statusCode, saved.body).toBe(200);
    const visitor = db.select().from(swimmers).where(eq(swimmers.groupId, other)).get()!.id;

    const home = { today: w.addSession(0, { coachId }), before: w.addSession(-1, { coachId }) };
    const away = {
      today: w.addSession(0, { groupId: other, coachId }),
      before: w.addSession(-1, { groupId: other, coachId }),
    };
    const call = async (sessionId: string, swimmerId: string) =>
      (
        await put(
          app,
          `/api/sessions/${sessionId}/attendance`,
          { entries: [{ swimmerId, status: "present", updatedAt: new Date().toISOString() }] },
          adminCookie,
        )
      ).statusCode;
    const range = `from=${addDays(today, -1)}&to=${today}`;
    const awaited = Object.fromEntries(
      (await get(app, "/api/admin/planning?" + range, adminCookie))
        .json()
        .sessions.map((s: { id: string; swimmerCount: number }) => [s.id, s.swimmerCount]),
    );
    expect(awaited).toMatchObject({
      [home.today]: 0,
      [home.before]: 1,
      [away.today]: 1,
      [away.before]: 0,
    });
    expect(await call(away.before, visitor)).toBe(400);
    expect(await call(home.today, id)).toBe(400);
    expect(await call(away.today, visitor)).toBe(200);
    expect(await call(home.before, id)).toBe(200);
    expect(() => assertCallComplete(db, away.today, other)).not.toThrow();

    // Someone who comes another day does not take the same place.
    const peer = uuidv7();
    db.insert(swimmers)
      .values({ ...w.profile, id: peer, groupId: other, firstName: "Test" })
      .run();
    db.insert(enrollments)
      .values({ swimmerId: peer, personId: peer, ...period, days: [before] })
      .run();
    expect(occupancy(db, other)).toEqual({ count: 1, peak: 1 });

    // Only the marked sessions count, and the phones receive the days.
    db.update(sessions).set({ status: "done" }).run();
    const f = { from: addDays(today, -5), to: today };
    const rate = () => swimmerStats(db, f).find((s) => s.swimmerId === visitor);
    expect(rate()).toMatchObject({ sessions: 1, present: 1, rate: 1 });
    expect(stats(db, f, "month", visitor).map((s) => s.sessions)).toEqual([1]);
    const phone = (await get(app, "/api/sync/bootstrap", adminCookie)).json().swimmers;
    expect(phone.find((s: { id: string }) => s.id === visitor).period.days).toEqual([day]);

    // An older page sends no days: they are kept. An explicit null brings every session back.
    const edit = async (p: object) => {
      const { updatedAt } = (await w.record()).json();
      expect((await save({ updatedAt, period: p })).statusCode).toBe(200);
      return (await w.record()).json().period.days;
    };
    expect(await edit(period)).toEqual([before]);
    expect(await edit({ ...period, days: null })).toBeNull();
    expect(await call(home.today, id)).toBe(200);
  } finally {
    await w.app.close();
  }
});
