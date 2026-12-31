import { addDays, uuidv7 } from "@aquapresence/shared";
import { expect, it } from "vitest";
import { lanePlans, venueDirectory } from "../db/schema.js";
import { adminWorld, get, post } from "../test-utils.js";

const path = "/api/admin/lanes";

it("plans lanes, shows them to the coach, changes one session and goes away when switched off", async () => {
  const w = await adminWorld();
  try {
    const { app, addSession, groupId, today, adminCookie: admin, coachCookie: coach } = w;
    const next = addSession(1),
      other = addSession(2),
      past = addSession(-1);
    const boot = async () => (await get(app, "/api/sync/bootstrap", coach)).json();
    const planned = async (id: string) =>
      (
        await get(
          app,
          `/api/admin/planning?from=${addDays(today, -1)}&to=${addDays(today, 3)}`,
          admin,
        )
      )
        .json()
        .sessions.find((s: { id: string }) => s.id === id).laneUse;

    // Off by default: nothing leaves the server.
    const first = (await get(app, path, admin)).json();
    expect(first).toMatchObject({ revision: null, plan: { enabled: false, pools: [] } });
    expect((await boot()).lanes).toBeUndefined();
    expect(await planned(next)).toBeNull();
    const one = (sessionId: string, lanes: number[] | null, cookie = admin) =>
      post(app, path + "/session", { sessionId, lanes }, cookie);
    expect((await one(next, [1])).statusCode).toBe(409);

    const plan = {
      enabled: true,
      pools: [{ name: "Bassin", count: 6 }],
      groups: { [groupId]: [1, 2], [uuidv7()]: [3] },
      slots: {},
    };
    const save = (revision: string | null, p: object = plan, cookie = admin) =>
      post(app, path, { revision, plan: p }, cookie);
    expect((await save(null, plan, coach)).statusCode).toBe(403);
    expect((await get(app, path, coach)).statusCode).toBe(403);
    expect((await one(next, [1], coach)).statusCode).toBe(403);
    expect((await save(null, { ...plan, pools: [{ name: "Bassin", count: 0 }] })).statusCode).toBe(
      400,
    );
    const saved = await save(null);
    expect(saved.statusCode, saved.body).toBe(200);
    // An unknown group is not kept, and a second editor cannot overwrite the first.
    expect(saved.json().plan.groups).toEqual({ [groupId]: [1, 2] });
    expect((await save(null)).statusCode).toBe(409);

    expect(await planned(next)).toMatchObject({ pool: "Bassin", lanes: [1, 2], special: false });
    expect(await planned(past)).toBeNull();
    expect((await one(next, [5])).json().laneUse).toMatchObject({ lanes: [5], special: true });
    expect((await one(uuidv7(), [5])).statusCode).toBe(404);
    expect((await one(past, [5])).statusCode).toBe(409);
    expect(await planned(other)).toMatchObject({ lanes: [1, 2] });
    expect((await boot()).lanes.sessions[next].lanes).toEqual([5]);

    // The settings page never loses the exception, and its revision is still the right one.
    const off = await save(saved.json().revision, { ...plan, enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    expect((await boot()).lanes).toBeUndefined();
    expect(await planned(next)).toBeNull();
    expect((await save(off.json().revision)).statusCode).toBe(200);
    expect(await planned(next)).toMatchObject({ lanes: [5] });
    expect((await one(next, null)).json().laneUse).toMatchObject({ lanes: [1, 2] });

    // Both PDFs are still built with lanes on them.
    for (const url of [`/api/admin/planning.pdf?week=${today}`, `/api/sessions/${next}/sheet.pdf`])
      expect((await get(app, url, admin)).statusCode, url).toBe(200);
  } finally {
    await w.app.close();
  }
});

it("changes lanes during a session, for one weekly slot or one session only", async () => {
  const w = await adminWorld();
  try {
    const { app, groupId, today, adminCookie: admin } = w;
    const next = w.addSession(1);
    const slot = await post(
      app,
      `/api/admin/groups/${groupId}/slots`,
      { weekday: 1, startTime: "18:00", endTime: "19:00", location: "Bassin" },
      admin,
    );
    const slotId: string = slot.json().id ?? slot.json().slot.id;
    const steps = [{ at: 30, lanes: [1] }];
    const plan = {
      enabled: true,
      pools: [{ name: "Bassin", count: 6 }],
      groups: { [groupId]: [1, 2] },
      slots: { [slotId]: [1, 2, 3] },
    };
    const save = (revision: string | null, p: object) =>
      post(app, path, { revision, plan: p }, admin);
    const first = await save(null, { ...plan, slotSteps: { [slotId]: steps, [uuidv7()]: steps } });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().plan.slotSteps).toEqual({ [slotId]: steps });
    // A page still open on the previous version sends no steps: they are kept.
    const old = await save(first.json().revision, plan);
    expect(old.json().plan.slotSteps).toEqual({ [slotId]: steps });
    // Back to the usual lanes: nothing is left behind.
    const usual = await save(old.json().revision, { ...plan, slots: {}, slotSteps: {} });
    expect(usual.json().plan.slotSteps).toEqual({});

    const one = (body: object) => post(app, path + "/session", { sessionId: next, ...body }, admin);
    expect((await one({ lanes: [1, 2], steps })).json().laneUse).toMatchObject({ steps });
    // Same for one session: only an explicit empty list removes the changes.
    expect((await one({ lanes: [3] })).json().laneUse).toMatchObject({ lanes: [3], steps });
    expect((await one({ lanes: [3], steps: [] })).json().laneUse.steps).toEqual([]);
    expect((await one({ lanes: [1, 2], steps })).statusCode).toBe(200);
    expect((await one({ lanes: [1], steps: [{ at: 7, lanes: [1] }] })).statusCode).toBe(400);
    expect(
      (await get(app, "/api/sync/bootstrap", w.coachCookie)).json().lanes.sessions[next].steps,
    ).toEqual(steps);
    for (const url of [`/api/admin/planning.pdf?week=${today}`, `/api/sessions/${next}/sheet.pdf`])
      expect((await get(app, url, admin)).statusCode, url).toBe(200);
    expect((await one({ lanes: null })).json().laneUse).toMatchObject({ lanes: [1, 2], steps: [] });
  } finally {
    await w.app.close();
  }
});

it("forgets the exceptions of past sessions at the next change", async () => {
  const w = await adminWorld();
  try {
    const old = w.addSession(-1);
    const at = addDays(w.today, -1);
    const plan = { enabled: true, pools: [{ name: "Bassin", count: 4 }], groups: {}, slots: {} };
    const payload = JSON.stringify({ ...plan, sessions: { [old]: { date: at, lanes: [1] } } });
    const revision = uuidv7();
    w.db.insert(lanePlans).values({ id: 1, revision, payload }).run();
    expect((await post(w.app, path, { revision, plan }, w.adminCookie)).statusCode).toBe(200);
    expect(JSON.parse(w.db.select().from(lanePlans).get()!.payload).sessions).toEqual({});
  } finally {
    await w.app.close();
  }
});

it("proposes the place most slots use before the other pools of the directory", async () => {
  const w = await adminWorld();
  try {
    const venue = (name: string, kind: string, parent: string | null) => ({
      id: uuidv7(),
      name,
      kind,
      parent,
      capacity: null,
      aliases: [],
      open: [],
    });
    const site = venue("Complexe", "site", null);
    const venues = [
      site,
      venue("Bassin extérieur", "pool", site.id),
      venue("Musculation", "room", site.id),
    ];
    w.db
      .insert(venueDirectory)
      .values({ id: 1, revision: uuidv7(), payload: JSON.stringify(venues) })
      .run();
    const at = { startTime: "18:00", endTime: "19:00" };
    for (const [weekday, location] of [
      [1, "Musculation"],
      [2, "Piscine municipale"],
    ])
      expect(
        (
          await post(
            w.app,
            `/api/admin/groups/${w.groupId}/slots`,
            { ...at, weekday, location },
            w.adminCookie,
          )
        ).statusCode,
      ).toBe(201);
    expect((await get(w.app, path, w.adminCookie)).json().places).toEqual([
      "Piscine municipale",
      "Bassin extérieur",
    ]);
  } finally {
    await w.app.close();
  }
});
