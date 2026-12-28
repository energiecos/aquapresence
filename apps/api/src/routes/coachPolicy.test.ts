import { it, expect } from "vitest";
import {
  uuidv7,
  addDays,
  isoWeekday,
  supervisionIssue,
  type Supervision,
  type Proposal,
} from "@aquapresence/shared";
import { adminWorld, post, get } from "../test-utils.js";
import { groups } from "../db/schema.js";

async function setup() {
  const w = await adminWorld(),
    { app, db, adminCookie, groupId } = w;
  const base = db.select().from(groups).get()!;
  const ids = [groupId, uuidv7(), uuidv7()];
  for (const id of ids.slice(1))
    db.insert(groups)
      .values({ ...base, id, name: "Test " + id })
      .run();
  const site = uuidv7(),
    pool = uuidv7(),
    location = "Bassin A";
  const draft = {
    revision: null,
    venues: [
      { id: site, name: "Site", kind: "site", capacity: 80, aliases: [], open: [], parent: null },
      {
        id: pool,
        name: location,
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
  expect((await post(app, path + "apply", { ...draft, token }, adminCookie)).statusCode).toBe(200);
  const policy: Supervision = {
    groups: 2,
    swimmers: 20,
    gap: 15,
    exceptions: [],
    allowed: [{ location: pool, teams: ids }],
  };
  const url = "/api/admin/coach-policy";
  const apply = (revision: string | null = null) =>
    post(app, url, { revision, confirmed: true, policy }, adminCookie);
  const day = addDays(w.today, 1),
    startTime = "18:00",
    endTime = "19:00";
  const session = (id: string, start = startTime, place = location, end = endTime) =>
    post(
      app,
      "/api/sessions",
      { id: uuidv7(), date: day, groupId: id, startTime: start, endTime: end, location: place },
      w.coachCookie,
    );
  return { ...w, url, apply, ids, location, day, policy, session };
}
it("uses the same two-group rule for simulation and manual sessions, rejects a third and impossible travel", async () => {
  const w = await setup();
  try {
    const {
      url,
      app,
      coachCookie,
      adminCookie,
      day,
      ids,
      coach,
      apply,
      policy,
      location,
      session,
      seasonId,
    } = w;
    expect((await get(app, url, coachCookie)).statusCode).toBe(403);
    expect(
      (await post(app, url, { revision: null, confirmed: true, policy }, coachCookie)).statusCode,
    ).toBe(403);
    expect((await apply()).statusCode).toBe(200);
    expect((await apply()).statusCode).toBe(409);
    const open = [{ day: isoWeekday(day), start: "18:00", end: "19:00" }];
    const p: Proposal = {
      seasonId,
      location,
      from: day,
      to: day,
      capacity: 40,
      open,
      coaches: [{ id: coach.id, available: open }],
      teams: ids.map((id) => ({
        id,
        count: 1,
        duration: 60,
        latest: "19:00",
        minAge: 0,
        maxAge: 120,
        size: 8,
        level: "Loisir",
      })),
    };
    const preview = () => post(app, "/api/admin/planner/preview", p, adminCookie);
    const result = await preview();
    expect(result.json().rows, result.body).toHaveLength(2);
    expect(result.json().warnings[0]).toContain("groupes simultanés");
    expect((await session(ids[0]!)).statusCode).toBe(201);
    expect((await session(ids[1]!)).statusCode).toBe(201);
    expect((await session(ids[2]!)).statusCode).toBe(409);
    expect((await session(ids[2]!, "19:10", "Ailleurs", "20:00")).statusCode).toBe(409);

    const query = "?seasonId=" + seasonId + "&from=" + day + "&to=" + day;
    const pay = "/api/admin/payroll";
    await post(
      app,
      pay + "/rates",
      {
        coachId: coach.id,
        startDate: day,
        endDate: day,
        startTime: "00:00",
        endTime: "23:59",
        cents: 2000,
      },
      adminCookie,
    );
    const report = (await get(app, pay + query, adminCookie)).json();
    expect(report.coaches.find((c: { id: string }) => c.id === coach.id).remaining).toMatchObject({
      minutes: 60,
      cents: 2000,
    });
    expect((await session(ids[2]!, "19:15", "Ailleurs", "20:00")).statusCode).toBe(201);
  } finally {
    await w.app.close();
  }
});

it("checks weekly assignments and individual thresholds and flags prior timetable conflicts", async () => {
  const w = await setup();
  try {
    const { app, coach, ids, apply, location, adminCookie, policy } = w;
    const slot = (id: string) =>
      post(
        app,
        "/api/admin/groups/" + id + "/slots",
        { weekday: 1, startTime: "18:00", endTime: "19:00", location },
        adminCookie,
      );
    await apply();
    expect((await slot(ids[0]!)).statusCode).toBe(201);
    expect((await slot(ids[1]!)).statusCode).toBe(201);
    expect((await slot(ids[2]!)).statusCode).toBe(409);
    const { revision } = (await get(app, w.url, adminCookie)).json();
    policy.exceptions.push({ coach: coach.id, groups: 1, swimmers: 12 });
    const saved = await apply(revision);
    expect(saved.json().issues).toHaveLength(2);
    const single = {
      coachId: coach.id,
      groupId: ids[0]!,
      startTime: "18:00",
      endTime: "19:00",
      location,
    };
    expect(supervisionIssue(policy, [], single, [], new Map([[single.groupId, 13]]))).toContain(
      "nageurs",
    );
  } finally {
    await w.app.close();
  }
});
