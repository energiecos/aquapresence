import { it, expect } from "vitest";
import { uuidv7, addDays, isoWeekday, venueOverflow, type Venue } from "@aquapresence/shared";
import { adminWorld, post, get } from "../test-utils.js";
import { sessions } from "../db/schema.js";

async function setup() {
  const w = await adminWorld(),
    { app, adminCookie } = w;
  const site: Venue = {
    id: uuidv7(),
    parent: null,
    name: "Complexe",
    capacity: null,
    kind: "site",
    open: [],
    aliases: [],
  };
  const pool: Venue = { ...site, id: uuidv7(), kind: "pool", name: "Bassin", parent: site.id };
  const lane: Venue = {
    ...pool,
    id: uuidv7(),
    kind: "lane",
    parent: pool.id,
    name: "Ligne 1",
    aliases: ["Ancien couloir"],
  };
  const second: Venue = { ...lane, id: uuidv7(), name: "Ligne 2", aliases: [] };
  const venues = [site, pool, lane, second];
  const path = "/api/admin/venues",
    body = { venues, revision: null };
  const preview = () => post(app, path + "/preview", body, adminCookie);
  const apply = (token: string) => post(app, path + "/apply", { ...body, token }, adminCookie);
  const date = addDays(w.today, 1);
  const close = (location: string) =>
    post(
      app,
      "/api/admin/calendar/closures",
      {
        location,
        startDate: date,
        endDate: date,
        startTime: "09:00",
        endTime: "12:00",
        reason: "Entretien",
      },
      adminCookie,
    );
  return { ...w, venues, site, pool, lane, second, preview, apply, path, date, close };
}
it("previews aliases, refuses ambiguity and stale confirmation and isolates adjacent lanes", async () => {
  const w = await setup();
  try {
    const { db, app, addSession, coachCookie, path, preview, apply, lane, second, close, pool } = w;
    expect((await get(app, path, coachCookie)).statusCode).toBe(403);
    const a = addSession(1, { location: "Ancien couloir" }),
      b = addSession(1, { location: second.name });
    const finished = addSession(1, { location: lane.name, status: "done" });
    const status = (id: string) =>
      db
        .select()
        .from(sessions)
        .all()
        .find((r) => r.id === id)!.status;
    await close("Ligne 1");
    second.aliases = ["ANCIEN COULOIR"];
    expect((await preview()).statusCode).toBe(400);
    second.aliases = [];
    const result = await preview();
    expect(result.json().affected.map((r: { id: string }) => r.id)).toEqual([a]);
    expect(status(a)).toBe("planned");
    addSession(2, { location: "Autre" });
    expect((await apply(result.json().token)).statusCode).toBe(409);
    const token = (await preview()).json().token;
    expect((await apply(token)).statusCode).toBe(200);
    expect((await apply(token)).statusCode).toBe(409);
    expect(status(a)).toBe("cancelled");
    expect(status(b)).toBe("planned");
    await close(pool.name);
    expect(status(b)).toBe("cancelled");
    expect(status(finished)).toBe("done");
  } finally {
    await w.app.close();
  }
});

it("checks parent opening times and aggregate occupancy with back-to-back sessions", async () => {
  const w = await setup();
  try {
    const { app, groupId, adminCookie, date, site, venues, lane, second, pool, apply, preview } = w;
    site.open = [{ day: isoWeekday(date), start: "08:00", end: "19:00" }];
    pool.capacity = 2;
    expect((await apply((await preview()).json().token)).statusCode).toBe(200);
    const slot = {
      weekday: isoWeekday(date),
      startTime: "18:00",
      endTime: "19:30",
      location: lane.name,
    };
    expect(
      (await post(app, "/api/admin/groups/" + groupId + "/slots", slot, adminCookie)).statusCode,
    ).toBe(409);
    const event = {
      id: uuidv7(),
      groupId,
      date,
      location: "Ancien couloir",
      startTime: "18:00",
      endTime: "19:30",
    };
    expect((await post(app, "/api/sessions", event, adminCookie)).statusCode).toBe(409);
    const busy = [
      { groupId: "A", location: second.name, startTime: "18:00", endTime: "18:30" },
      { groupId: "B", location: second.name, startTime: "18:30", endTime: "19:00" },
    ];
    expect(venueOverflow(venues, event, busy, new Map())).toBeNull();
    expect(venueOverflow(venues, event, busy, new Map([["B", 2]]))).toBe(pool.name);
    w.addSession(1, { location: second.name, startTime: "18:00", endTime: "18:30" });
    w.addSession(1, { location: second.name, startTime: "18:00", endTime: "18:40" });
    expect(
      (await post(app, "/api/sessions", { ...event, endTime: "19:00" }, adminCookie)).statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
  }
});
