import { readFileSync } from "node:fs";
import { overviewSchema, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { auditLog, groups, swimmers, userDelegations, users } from "../db/schema.js";
import { addUser, adminWorld, get, login, patch, post } from "../test-utils.js";

/** The coach's team is `groupId`; `otherId` is a group they do not train. */
async function world() {
  const w = await adminWorld();
  const otherId = uuidv7(),
    alice = uuidv7(),
    ts = new Date().toISOString();
  w.db
    .insert(groups)
    .values({
      id: otherId,
      name: "Dauphins",
      coachIds: [w.coach2.id],
      color: "#112233",
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  w.db
    .insert(swimmers)
    .values({
      id: alice,
      groupId: otherId,
      firstName: "Alice",
      lastName: "Ailleurs",
      birthDate: "2015-03-01",
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  const sessionId = w.addSession(0, { groupId: otherId, coachId: w.coach2.id });
  const grant = async (body: object) => {
    const res = await patch(w.app, "/api/admin/users/" + w.coach.id, body, w.adminCookie);
    expect(res.statusCode, res.body).toBe(200);
    return login(w.app, "coach");
  };
  return { ...w, otherId, alice, sessionId, grant };
}

it("shows the whole club to the president, without letting them change another team's data", async () => {
  const w = await world();
  try {
    const { app, today, otherId, alice, sessionId } = w;
    const range = `from=${today}&to=${today}`;
    const reads = [
      `/api/sessions/${sessionId}/attendance`,
      `/api/stats?granularity=week&${range}&groupId=${otherId}`,
      `/api/exports?format=csv&${range}&groupIds=${otherId}`,
      `/api/sessions/${sessionId}/sheet.pdf`,
      "/api/admin/overview",
    ];
    const team = await w.grant({
      staffProfile: "president",
      permissions: ["planning", "sessions"],
    });
    const first = (await get(app, "/api/sync/bootstrap", team)).json();
    expect(first.groups.map((g: { id: string }) => g.id)).toEqual([w.groupId]);
    for (const url of reads) expect((await get(app, url, team)).statusCode, url).toBe(403);

    const club = await w.grant({ permissions: ["planning", "sessions", "roster", "club"] });
    for (const url of reads) expect((await get(app, url, club)).statusCode, url).toBe(200);
    // The attendance of the whole club left the application: the office can tell who took it.
    expect(
      w.db
        .select({ by: auditLog.userId })
        .from(auditLog)
        .where(eq(auditLog.action, "attendance.export"))
        .all(),
    ).toEqual([{ by: w.coach.id }]);
    // The device asks only for what changed since the first sync: new rights must bring everything.
    const next = (
      await get(app, "/api/sync/bootstrap?since=" + encodeURIComponent(first.serverTime), club)
    ).json();
    expect(next.full).toBe(true);
    expect(next.groups).toHaveLength(2);
    expect(next.sessions.map((s: { id: string }) => s.id)).toContain(sessionId);
    // A coach's card: the year, never the full birth date.
    expect(next.swimmers.find((s: { id: string }) => s.id === alice)).toMatchObject({
      birthDate: null,
      birthDatePrivate: true,
    });
    // The whole club without its money: the costs stay with the administrators.
    const seasonId = next.seasons[0].id;
    const summary = (cookie: string) =>
      get(app, `/api/reports/summary?seasonId=${seasonId}&period=season`, cookie);
    expect((await summary(w.adminCookie)).body).toContain("Coût estimé");
    const sport = await summary(club);
    expect(sport.json().scope).toBe("Tout le club");
    expect(sport.body).not.toMatch(/Coût|Budget|€/);
    const overview = overviewSchema.parse((await get(app, "/api/admin/overview", club)).json());
    expect(overview.incompleteFiles).toBeUndefined();
    expect(overview.incompatible).toBeUndefined();
    const planning = (await get(app, "/api/admin/planning?" + range, club)).json();
    expect(planning.sessions.map((s: { id: string }) => s.id)).toContain(sessionId);
    expect(
      (await post(app, "/api/admin/roster/export", { groupId: otherId }, club)).json().count,
    ).toBe(1);
    const day = (await get(app, "/api/today", club)).json();
    expect(day.others.find((s: { id: string }) => s.id === sessionId).availableActions).toEqual([]);

    // Reading is not writing.
    const refused = [
      await post(app, `/api/sessions/${sessionId}/takeover`, {}, club),
      await patch(app, `/api/swimmers/${alice}`, { firstName: "Autre" }, club),
      await post(
        app,
        "/api/sync/push",
        {
          mutations: [
            {
              id: uuidv7(),
              type: "session.takeover",
              clientUpdatedAt: new Date().toISOString(),
              payload: { sessionId },
            },
          ],
        },
        club,
      ),
      await post(app, "/api/admin/sessions/remove", { ids: [sessionId] }, club),
      await get(app, "/api/admin/files", club),
      await get(app, "/api/admin/users", club),
    ];
    expect(refused.map((r) => r.statusCode)).toEqual([403, 403, 200, 404, 403, 403]);
    expect(refused[2]!.json().rejected[0].code).toBe("FORBIDDEN");
    expect(w.db.select().from(swimmers).where(eq(swimmers.id, alice)).get()!.firstName).toBe(
      "Alice",
    );
  } finally {
    await w.app.close();
  }
});

it("0036 opens the whole club to the presidents who are not limited to some groups", async () => {
  const w = await adminWorld();
  try {
    const grants = {
      president: { staffProfile: "president", permissions: ["payroll"] },
      bare: { staffProfile: "president" },
      partial: { staffProfile: "president", permissions: ["planning"], grantGroups: [w.groupId] },
      sports: { staffProfile: "sports", permissions: ["planning"] },
    } as const;
    const ids = new Map<string, string>();
    for (const [name, grant] of Object.entries(grants)) {
      const { id } = await addUser(w.db, name, { updatedAt: "2026-01-01T00:00:00.000Z" });
      ids.set(id, name);
      w.db
        .insert(userDelegations)
        .values({ userId: id, grants: structuredClone(grant) as never })
        .run();
    }
    for (const sql of readFileSync(
      new URL("../db/migrations/0036_club_view.sql", import.meta.url),
      "utf8",
    ).split("--> statement-breakpoint"))
      w.db.$client.exec(sql);
    const after = Object.fromEntries(
      w.db
        .select()
        .from(userDelegations)
        .all()
        .map((d) => [ids.get(d.userId), d.grants]),
    );
    expect(after).toEqual({
      ...grants,
      president: { staffProfile: "president", permissions: ["payroll", "club"] },
      bare: { staffProfile: "president", permissions: ["club"] },
    });
    // Their devices must fetch everything again.
    const touched = w.db
      .select()
      .from(users)
      .all()
      .filter((u) => ids.has(u.id));
    for (const u of touched)
      expect(u.updatedAt > "2026-06-01T00:00:00.000Z", u.username).toBe(
        ["president", "bare"].includes(u.username),
      );
  } finally {
    await w.app.close();
  }
});
