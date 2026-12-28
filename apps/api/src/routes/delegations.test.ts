import { expect, it } from "vitest";
import { uuidv7, canAccess, PERMISSIONS } from "@aquapresence/shared";
import { groups, swimmers, userDelegations } from "../db/schema.js";
import { adminWorld, post, patch, get, login } from "../test-utils.js";
it("limits financial staff to delegated functions, revokes sessions on changes and rejects stale grants", async () => {
  const w = await adminWorld();
  try {
    const { app, coachCookie: initial, adminCookie: admin, coach } = w;
    const url = "/api/admin/users/" + coach.id;
    const report =
      "/api/admin/payroll?seasonId=" + w.seasonId + "&from=" + w.today + "&to=" + w.today;
    expect((await patch(app, url, { permissions: ["payroll"] }, initial)).statusCode).toBe(403);
    expect((await patch(app, url, { permissions: ["users"] }, admin)).statusCode).toBe(400);
    expect(
      (await patch(app, url, { staffProfile: "treasurer", permissions: ["payroll"] }, admin))
        .statusCode,
    ).toBe(200);
    expect((await get(app, "/api/auth/me", initial)).statusCode).toBe(401);
    const cookie = await login(app, "coach");
    const me = (await get(app, "/api/auth/me", cookie)).json().user;
    expect(me).toMatchObject({
      role: "coach",
      permissions: ["payroll"],
      staffProfile: "treasurer",
    });
    expect((await get(app, report, cookie)).statusCode).toBe(200);
    expect((await get(app, report.replace("payroll?", "payroll.xlsx?"), cookie)).statusCode).toBe(
      200,
    );
    expect((await get(app, "/api/admin/seasons", cookie)).statusCode).toBe(200);
    for (const route of [
      "users",
      "groups",
      "archives",
      "planner",
      "audit",
      "calendar",
      "overview",
    ]) {
      expect((await get(app, "/api/admin/" + route, cookie)).statusCode, route).toBe(403);
    }
    expect((await post(app, "/api/admin/seasons", {}, cookie)).statusCode).toBe(403);
    expect((await post(app, "/api/admin/backup-pc", {}, cookie)).statusCode).toBe(403);
    expect(
      (await patch(app, url, { permissions: [], expectedUpdatedAt: me.updatedAt }, admin))
        .statusCode,
    ).toBe(200);
    expect(
      (await patch(app, url, { permissions: ["payroll"], expectedUpdatedAt: me.updatedAt }, admin))
        .statusCode,
    ).toBe(409);
    expect((await get(app, report, cookie)).statusCode).toBe(401);
    expect((await get(app, report, await login(app, "coach"))).statusCode).toBe(403);
  } finally {
    await w.app.close();
  }
});
it("intersects roster and planning grants with team assignments, including an explicit empty scope", async () => {
  const w = await adminWorld();
  try {
    const { app, db, groupId, adminCookie: admin } = w;
    const otherId = uuidv7(),
      hidden = uuidv7(),
      ts = new Date().toISOString();
    const route = "/api/admin/users/" + w.coach.id;
    const planning = "/api/admin/planning?from=" + w.today + "&to=" + w.today;
    const roster = "/api/admin/roster/export";
    for (const id of [groupId, otherId, hidden]) {
      if (id !== groupId)
        db.insert(groups)
          .values({
            id,
            name: "Autre " + id,
            coachIds: id === hidden ? [] : [w.coach.id],
            createdAt: ts,
            updatedAt: ts,
            color: "#112233",
          })
          .run();
      db.insert(swimmers)
        .values({
          id: uuidv7(),
          groupId: id,
          firstName: "Alice",
          lastName: id,
          birthDate: "2015-03-01",
          createdAt: ts,
          updatedAt: ts,
        })
        .run();
      w.addSession(0, { groupId: id });
    }
    const update = async (grantGroups: string[] | null) => {
      expect(
        (
          await patch(
            app,
            route,
            { permissions: ["roster", "planning"], staffProfile: "secretary", grantGroups },
            admin,
          )
        ).statusCode,
      ).toBe(200);
      return login(app, "coach");
    };
    const cookie = await update([groupId, hidden]);
    expect(
      (await get(app, planning, cookie)).json().sessions.map((s: { groupId: string }) => s.groupId),
    ).toEqual([groupId]);
    const response = (await post(app, roster, {}, cookie)).json();
    expect(response.count).toBe(1);
    expect(response.parts[0]).toContain("Alice;2015;Poissons");
    for (const id of [otherId, hidden])
      expect((await post(app, roster, { groupId: id }, cookie)).statusCode).toBe(403);
    expect(
      (await post(app, "/api/admin/sessions/" + uuidv7() + "/assign", {}, cookie)).statusCode,
    ).toBe(403);
    const none = await update([]);
    expect((await get(app, planning, none)).json().sessions).toHaveLength(0);
    expect((await post(app, roster, {}, none)).json().count).toBe(0);
    const teams = await update(null);
    expect((await post(app, roster, {}, teams)).json().count).toBe(2);
    db.update(groups).set({ coachIds: [] }).run();
    expect((await post(app, roster, {}, teams)).json().count).toBe(0);
  } finally {
    await w.app.close();
  }
});
it("keeps notice and closure delegations separate, preserves administration on upgrades and drops stale grants on demotion", async () => {
  const w = await adminWorld();
  try {
    const { app, db, adminCookie: admin, coach } = w;
    const route = "/api/admin/users/" + coach.id;
    const calendar = "/api/admin/calendar";
    const notice = {
      title: "AG",
      message: "Invitation",
      level: "event",
      audience: "coach",
      enabled: true,
      starts: "2020-01-01T00:00",
      ends: "2090-01-01T00:00",
    };
    const closure = {
      reason: "Travaux",
      location: "bassin",
      startDate: w.today,
      endDate: w.today,
      startTime: "18:00",
      endTime: "19:00",
    };
    const grant = async (permissions: string[]) => {
      expect((await patch(app, route, { permissions }, admin)).statusCode).toBe(200);
      return login(app, "coach");
    };
    const notices = await grant(["notices"]);
    expect((await post(app, calendar + "/notices", notice, notices)).statusCode).toBe(200);
    expect((await post(app, calendar + "/closures", closure, notices)).statusCode).toBe(403);
    const closures = await grant(["closures"]);
    expect((await post(app, calendar + "/closures", closure, closures)).statusCode).toBe(200);
    expect((await post(app, calendar + "/notices", notice, closures)).statusCode).toBe(403);
    expect((await get(app, calendar, closures)).json().notices).toEqual([]);
    const promoted = (await patch(app, route, { role: "admin" }, admin)).json().user;
    for (const p of PERMISSIONS) expect(canAccess(promoted, p)).toBe(true);
    expect(db.select().from(userDelegations).all()).toHaveLength(0);
    const demoted = (await patch(app, route, { role: "coach" }, admin)).json().user;
    expect(canAccess(demoted, "closures")).toBe(false);
    expect(
      (await patch(app, "/api/admin/users/" + w.admin.id, { role: "coach" }, admin)).statusCode,
    ).toBe(400);
  } finally {
    await w.app.close();
  }
});

it("sépare les délégations globales et les groupes et audite les fermetures", async () => {
  const w = await adminWorld();
  try {
    const { app, adminCookie: admin, coach } = w;
    const path = "/api/admin/users/" + coach.id;
    const permissions = ["closures", "notices", "payroll"];
    for (const grant of ["closures", "notices", "payroll"] as const)
      expect(canAccess({ role: "coach", permissions, grantGroups: [w.groupId] }, grant)).toBe(
        false,
      );
    expect(
      (await patch(app, path, { permissions, grantGroups: [w.groupId] }, admin)).statusCode,
    ).toBe(400);
    expect((await patch(app, path, { permissions, grantGroups: null }, admin)).statusCode).toBe(
      200,
    );
    const cookie = await login(app, "coach");
    const close = "/api/admin/calendar/closures";
    const data = {
      location: "",
      reason: "Travaux",
      startDate: w.today,
      endDate: w.today,
      startTime: "00:00",
      endTime: "23:59",
    };
    for (let n = 0; n < 11; n++) w.addSession(0);
    expect((await post(app, close, data, cookie)).statusCode).toBe(403);
    expect((await post(app, close, data, admin)).statusCode).toBe(200);
    const audit = w.db.$client
      .prepare("SELECT payload_json FROM audit_log WHERE action='closures.reconcile'")
      .get() as { payload_json: string };
    expect(JSON.parse(audit.payload_json).cancelled).toHaveLength(11);
  } finally {
    await w.app.close();
  }
});
