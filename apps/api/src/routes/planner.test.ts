import { addDays, isoWeekday, uuidv7, type Proposal } from "@aquapresence/shared";
import { eq, isNull } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  attendance,
  closures,
  coachAbsences,
  groups,
  seasons,
  sessions,
  slots,
  swimmers,
} from "../db/schema.js";
import { adminWorld, get, post } from "../test-utils.js";

async function setup() {
  const w = await adminWorld();
  const from = addDays(w.today, 1);
  const day = isoWeekday(from);
  const open = [{ day, start: "17:00", end: "18:00" }];
  const p: Proposal = {
    seasonId: w.seasonId,
    from,
    to: addDays(from, 21),
    location: "Piscine",
    capacity: 20,
    open,
    teams: [
      {
        id: w.groupId,
        count: 1,
        duration: 60,
        latest: "19:30",
        minAge: 0,
        maxAge: 120,
        size: 12,
        level: "Loisir",
      },
    ],
    coaches: [
      { id: w.coach.id, available: open },
      { id: w.coach2.id, available: open },
    ],
  };
  const path = "/api/admin/planner";
  const preview = () => post(w.app, path + "/preview", p, w.adminCookie);
  const publish = (token: string) =>
    post(w.app, path + "/publish", { proposal: p, token }, w.adminCookie);
  return { ...w, p, preview, publish, path };
}
it("admin only, considers recurring commitments, closures, existing sessions and applies only reviewed dates", async () => {
  const w = await setup();
  try {
    const { db, p, app, path } = w;
    expect((await get(app, path, w.coachCookie)).statusCode).toBe(403);
    expect((await post(app, path + "/preview", p, w.coachCookie)).statusCode).toBe(403);
    const result = await w.preview();
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().rows[0].dates).toHaveLength(4);
    expect(db.select().from(sessions).all()).toHaveLength(0);
    db.insert(closures)
      .values({
        id: uuidv7(),
        location: "piscine",
        startDate: p.from,
        endDate: p.from,
        startTime: "17:20",
        endTime: "19:00",
        reason: "travaux",
      })
      .run();
    w.addSession(8, { startTime: "16:30", endTime: "17:30" });
    expect((await w.publish(result.json().token)).statusCode).toBe(409);
    const next = (await w.preview()).json();
    expect(next.rows[0]).toMatchObject({ skipped: 2, coachId: w.coach.id });
    expect((await w.publish(next.token)).json()).toEqual({ created: 2 });
    expect((await w.publish(next.token)).statusCode).toBe(409);
    expect(db.select().from(sessions).all()).toHaveLength(3);
    db.insert(slots)
      .values({
        id: uuidv7(),
        groupId: w.groupId,
        weekday: p.open[0]!.day,
        startTime: "17:00",
        endTime: "18:00",
        updatedAt: new Date().toISOString(),
      })
      .run();
    expect((await w.preview()).json().rows).toEqual([]);
  } finally {
    await w.app.close();
  }
});
it("checks age bands, coach availability, headcount and competing teams sharing a pool", async () => {
  const w = await setup();
  try {
    const { db, p } = w;
    const now = new Date().toISOString();
    const groupId = uuidv7();
    db.insert(groups)
      .values({
        id: groupId,
        name: "Autre",
        color: "#11aaaa",
        coachIds: [w.coach.id, w.coach2.id],
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(swimmers)
      .values({
        id: uuidv7(),
        groupId,
        firstName: "A",
        lastName: "B",
        birthYear: 2000,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    p.teams.push({ ...p.teams[0]!, id: groupId, maxAge: 8 });
    expect((await w.preview()).json().warnings[0]).toContain("âge");
    p.teams[1]!.maxAge = 120;
    expect((await w.preview()).json().rows).toHaveLength(1);
    p.capacity = 24;
    const rows = (await w.preview()).json().rows;
    expect(rows).toHaveLength(2);
    expect(rows[0].coachId).not.toEqual(rows[1].coachId);
    p.coaches.pop();
    expect((await w.preview()).json().rows).toHaveLength(1);
    p.coaches = [];
    expect((await w.preview()).json().rows).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});

it("counts capacity concurrently across adjacent classes", async () => {
  const w = await setup();
  try {
    const groupId = uuidv7(),
      now = new Date().toISOString();
    w.db
      .insert(groups)
      .values({ id: groupId, name: "Autre", color: "#11aaaa", createdAt: now, updatedAt: now })
      .run();
    w.p.capacity = 13;
    w.addSession(1, { groupId, startTime: "17:00", endTime: "17:30" });
    w.addSession(1, { groupId, startTime: "17:30", endTime: "18:00" });
    expect((await w.preview()).json().rows[0].dates).toHaveLength(4);
    w.addSession(1, { groupId, startTime: "17:20", endTime: "17:40" });
    expect((await w.preview()).json().rows[0].dates).toHaveLength(3);
  } finally {
    await w.app.close();
  }
});

it("keeps named scenarios private and rejects concurrent edits and duplicate names", async () => {
  const w = await setup();
  try {
    const { app, path, p, adminCookie, coachCookie } = w;
    const url = path + "/scenarios",
      data = { name: "Lundi", proposal: p };
    expect((await post(app, url, data, coachCookie)).statusCode).toBe(403);
    expect((await get(app, path + "/library", coachCookie)).statusCode).toBe(403);
    const a = await post(app, url, data, adminCookie);
    expect(a.statusCode, a.body).toBe(200);
    const edit = a.json();
    expect(edit.revision).toBe(1);
    expect((await post(app, url, data, adminCookie)).statusCode).toBe(409);
    const next = { ...data, edit, proposal: { ...p, capacity: 51 } };
    const responses = await Promise.all([
      post(app, url, next, adminCookie),
      post(app, url, next, adminCookie),
    ]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await get(app, url + "/" + edit.id, adminCookie)).json()).toMatchObject({
      revision: 2,
      proposal: next.proposal,
    });
    expect((await get(app, url + "/" + edit.id + "?version=1", adminCookie)).json()).toMatchObject({
      revision: 1,
      proposal: p,
    });
    expect((await get(app, url + "/" + edit.id, coachCookie)).statusCode).toBe(403);
  } finally {
    await w.app.close();
  }
});

it("protects corrected sessions, calls and independent sessions and rejects stale or replayed withdrawals", async () => {
  const w = await setup();
  try {
    const { app, path, db, adminCookie } = w;
    expect((await w.publish((await w.preview()).json().token)).json()).toEqual({ created: 4 });
    const id = (await get(app, path + "/library", adminCookie)).json().publications[0].id;
    const remove = (token?: string) => post(app, path + "/withdraw", { id, token }, adminCookie);
    expect((await post(app, path + "/withdraw", { id }, w.coachCookie)).statusCode).toBe(403);
    const before = await remove();
    expect(before.statusCode, before.body).toBe(200);
    expect(before.json().items.map((i: { reason: string }) => i.reason)).toEqual(["", "", "", ""]);
    const [edited, marked] = db.select().from(sessions).all();
    const independent = w.addSession(3);
    db.update(sessions).set({ notes: "Décalée" }).where(eq(sessions.id, edited!.id)).run();
    const now = new Date().toISOString(),
      swimmerId = uuidv7();
    db.insert(swimmers)
      .values({
        id: swimmerId,
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(attendance)
      .values({
        sessionId: marked!.id,
        swimmerId,
        status: "present",
        updatedAt: now,
        updatedBy: w.admin.id,
      })
      .run();
    expect((await remove(before.json().token)).statusCode).toBe(409);
    const preview = (await remove()).json();
    expect(preview.items.map((i: { reason: string }) => i.reason)).toContain("Appel renseigné");
    expect((await remove(preview.token)).json()).toEqual({ removed: 2 });
    expect((await remove(preview.token)).statusCode).toBe(409);
    expect(
      db
        .select()
        .from(sessions)
        .where(isNull(sessions.deletedAt))
        .all()
        .map((s) => s.id)
        .sort(),
    ).toEqual([edited!.id, marked!.id, independent].sort());
  } finally {
    await w.app.close();
  }
});
it("replaces only the reviewed batch atomically and excludes coach leave", async () => {
  const w = await setup();
  try {
    const { app, db, p, path, adminCookie } = w;
    p.coaches.pop();
    expect((await w.publish((await w.preview()).json().token)).json()).toEqual({ created: 4 });
    const replace = (await get(app, path + "/library", adminCookie)).json().publications[0].id;
    const preview = () => post(app, path + "/preview?replace=" + replace, p, adminCookie);
    const commit = (token: string) =>
      post(app, path + "/publish", { proposal: p, token, replace }, adminCookie);
    const initial = (await preview()).json();
    expect(initial.withdrawal.items).toHaveLength(4);
    db.insert(coachAbsences)
      .values({
        userId: w.coach.id,
        id: uuidv7(),
        startDate: p.from,
        endDate: p.from,
        startTime: "17:30",
        endTime: "19:00",
        approval: false,
      })
      .run();
    expect((await commit(initial.token)).statusCode).toBe(409);
    const count = () => db.select().from(sessions).where(isNull(sessions.deletedAt)).all().length;
    expect(count()).toBe(4);
    const next = (await preview()).json();
    expect(next.rows[0].dates).toHaveLength(3);
    expect((await commit(next.token)).json()).toEqual({ created: 3 });
    expect((await commit(next.token)).statusCode).toBe(409);
    expect(count()).toBe(3);
  } finally {
    await w.app.close();
  }
});

it("cannot replay an old confirmation after withdrawing all of its dates", async () => {
  const w = await setup();
  try {
    const { path, app, adminCookie } = w;
    const first = (await w.preview()).json();
    expect((await w.publish(first.token)).statusCode).toBe(200);
    const id = (await get(app, path + "/library", adminCookie)).json().publications[0].id;
    const url = path + "/withdraw";
    const { token } = (await post(app, url, { id }, adminCookie)).json();
    expect((await post(app, url, { id, token }, adminCookie)).json()).toEqual({ removed: 4 });
    expect((await w.publish(first.token)).statusCode).toBe(409);
    const next = (await w.preview()).json();
    expect(next.rows).toEqual(first.rows);
    expect((await w.publish(next.token)).statusCode).toBe(200);
  } finally {
    await w.app.close();
  }
});

it("uses the registered pool limit and refuses an outdated forecast", async () => {
  const w = await setup();
  try {
    const { app, adminCookie, p, preview, publish } = w;
    const prior = (await preview()).json();
    const site = uuidv7();
    const draft = {
      revision: null,
      venues: [
        { id: site, name: "Site", kind: "site", capacity: 10, aliases: [], open: [], parent: null },
        {
          id: uuidv7(),
          name: p.location,
          kind: "pool",
          aliases: [],
          open: [],
          capacity: null,
          parent: site,
        },
      ],
    };
    const path = "/api/admin/venues/";
    const { token } = (await post(app, path + "preview", draft, adminCookie)).json();
    expect((await post(app, path + "apply", { ...draft, token }, adminCookie)).statusCode).toBe(
      200,
    );
    expect((await publish(prior.token)).statusCode).toBe(409);
    expect((await preview()).json().rows).toEqual([]);
  } finally {
    await w.app.close();
  }
});

it("pins a non-grid time, refuses an impossible pin and recalculates after pricing changes", async () => {
  const w = await setup();
  try {
    const { p, coach, preview, publish, app, adminCookie } = w;
    p.open[0]!.end = "19:00";
    p.teams[0]!.fixed = [{ day: p.open[0]!.day, start: "17:10", coachId: coach.id }];
    const first = (await preview()).json();
    expect(first.rows[0]).toMatchObject({ start: "17:10", end: "18:10", coachId: coach.id });
    expect(first.metrics).toMatchObject({
      minutes: 240,
      missingMinutes: 240,
      cents: 0,
      scheduled: 1,
    });
    expect(
      (
        await post(
          app,
          "/api/admin/payroll/rates",
          {
            coachId: coach.id,
            startDate: p.from,
            endDate: p.to,
            startTime: "00:00",
            endTime: "23:59",
            cents: 2000,
          },
          adminCookie,
        )
      ).statusCode,
    ).toBe(200);
    expect((await publish(first.token)).statusCode).toBe(409);
    expect((await preview()).json().metrics).toMatchObject({
      minutes: 240,
      missingMinutes: 0,
      cents: 8000,
    });
    p.teams[0]!.fixed[0]!.start = "18:30";
    const bad = (await preview()).json();
    expect(bad.fixedMissing).toBe(1);
    expect(bad.rows).toHaveLength(0);
    expect((await publish(bad.token)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});
it("respects preferred hours, daily minutes and pauses around other sessions", async () => {
  const w = await setup();
  try {
    const { p, coach, preview } = w;
    p.open[0]!.end = "19:00";
    p.coaches = p.coaches.slice(0, 1);
    const selected = p.coaches[0]!;
    selected.preferred = [{ day: p.open[0]!.day, start: "18:00", end: "19:00" }];
    expect((await preview()).json().rows[0].start).toBe("18:00");
    w.addSession(1, { coachId: coach.id, startTime: "16:00", endTime: "17:00" });
    selected.pause = 90;
    expect((await preview()).json().rows[0].dates).toHaveLength(3);
    selected.pause = 0;
    selected.dailyMax = 100;
    expect((await preview()).json().rows[0].dates).toHaveLength(3);
    selected.dailyMax = 120;
    expect((await preview()).json().rows[0].dates).toHaveLength(4);
  } finally {
    await w.app.close();
  }
});

it("keeps seasonal coach declarations private and rechecks them before publication", async () => {
  const w = await setup();
  try {
    const { p, preview, publish, app, coachCookie, adminCookie, coach } = w;
    p.coaches = p.coaches.slice(0, 1);
    const first = (await preview()).json();
    const path = "/api/coach-hours";
    const body = { seasonId: p.seasonId, available: [], preferred: [], revision: null };
    const saved = await post(app, path, body, coachCookie);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().entries[0].coachId).toBe(coach.id);
    expect((await get(app, path, adminCookie)).json().entries).toEqual([]);
    expect((await post(app, path, body, coachCookie)).statusCode).toBe(409);
    expect((await publish(first.token)).statusCode).toBe(409);
    expect((await preview()).json().rows).toHaveLength(0);
    const revision = saved.json().entries[0].revision;
    const next = await post(
      app,
      path,
      { ...body, revision, available: p.open, preferred: p.open },
      coachCookie,
    );
    expect(next.statusCode).toBe(200);
    expect((await preview()).json().rows[0].dates).toHaveLength(4);
    expect((await publish(first.token)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("compares three 365-day forecasts, moves a pinned class and refuses a newly closed pool", async () => {
  const w = await setup();
  try {
    const { db, p, coach, preview, publish } = w;
    p.to = addDays(p.from, 364);
    db.update(seasons).set({ endDate: p.to }).where(eq(seasons.id, p.seasonId)).run();
    p.open[0]!.end = "20:00";
    const tokens = new Set<string>();
    let last = "";
    for (const start of ["17:00", "17:30", "18:00"]) {
      p.teams[0]!.fixed = [{ day: p.open[0]!.day, start, coachId: coach.id }];
      const forecast = (await preview()).json();
      expect(forecast.rows[0].start).toBe(start);
      expect(forecast.metrics.dates).toBe(53);
      expect(forecast.metrics.minutes).toBe(53 * 60);
      last = forecast.token;
      tokens.add(last);
    }
    expect(tokens.size).toBe(3);
    db.insert(closures)
      .values({
        id: uuidv7(),
        location: p.location,
        startDate: p.from,
        endDate: p.from,
        startTime: "18:00",
        endTime: "19:00",
        reason: "Travaux",
      })
      .run();
    expect((await publish(last)).statusCode).toBe(409);
    const next = (await preview()).json();
    expect(next.metrics.dates).toBe(52);
    expect(next.metrics.skipped).toBe(1);
    expect(db.select().from(sessions).all()).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});
