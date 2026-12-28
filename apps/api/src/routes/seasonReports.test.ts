import { it, expect } from "vitest";
import { uuidv7, addDays, reportOptions, seasonSummary } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, post, get } from "../test-utils.js";
import { seasons, swimmers, groups, attendance, reportJobs, timesheets } from "../db/schema.js";
import { scheduledReports, generate } from "../services/seasonReports.js";
import { PDFDocument } from "pdf-lib";

it("compares equal periods and strips all financials and revoked teams from each export", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, seasonId, coachCookie, adminCookie, today } = w;
    const old = uuidv7(),
      id = uuidv7(),
      now = new Date().toISOString();
    db.insert(seasons)
      .values({
        id: old,
        label: "Avant",
        startDate: addDays(today, -470),
        endDate: addDays(today, -105),
        status: "closed",
      })
      .run();
    db.insert(swimmers)
      .values({ id, groupId, firstName: "Alice", lastName: "Test", createdAt: now, updatedAt: now })
      .run();
    for (const offset of [-420, -2, -1]) {
      const sessionId = w.addSession(offset, {
        seasonId: offset < -100 ? old : seasonId,
        status: offset === -1 ? "planned" : "done",
        coachId: w.coach.id,
      });
      db.insert(attendance)
        .values({
          swimmerId: id,
          sessionId,
          status: offset === -2 ? "retard" : "absent",
          updatedAt: now,
          updatedBy: w.coach.id,
        })
        .run();
    }
    const budget = { action: "budget", seasonId, cents: 301000 };
    const settings = "/api/reports/settings";
    expect((await post(app, settings, budget, coachCookie)).statusCode).toBe(403);
    expect((await post(app, settings, budget, adminCookie)).statusCode).toBe(200);
    const url = "/api/reports/summary?period=season&seasonId=" + seasonId + "&compare=" + old;
    const r = seasonSummary.parse((await get(app, url, adminCookie)).json());
    expect(r.periods[1]!.to).toBe(addDays(today, -370));
    const rows = Object.fromEntries(r.periods[0]!.values);
    expect(rows["Taux de présence"]).toBe("100,0 %");
    expect(rows["Effectif documenté"]).toBe("1");
    expect(rows["Appels partiels exclus"]).toBe("1");
    expect(rows["Budget au prorata des jours"]).toBe("1010,00 €");
    expect(rows["Temps sans tarif"]).toBe("1 h 00");
    expect(rows["Coût estimé moins budget"]).toBe("Indisponible");
    expect(Object.fromEntries(r.periods[1]!.values)["Taux de présence"]).toBe("0,0 %");
    const coach = await get(app, url, coachCookie);
    expect(coach.body).not.toMatch(/budget|tarif|coût|validées|€/i);
    expect((await get(app, "/api/reports/options", coachCookie)).body).not.toMatch(
      /budget|enabled/,
    );
    const csv = await get(app, url + "&format=csv", coachCookie);
    expect(csv.body).toContain("100,0 %");
    expect(csv.body).not.toMatch(/budget|tarif|coût|€/i);
    const pdf = await get(app, url + "&format=pdf", coachCookie);
    expect((await PDFDocument.load(pdf.rawPayload)).getPageCount()).toBe(1);
    db.update(groups).set({ coachIds: [] }).where(eq(groups.id, groupId)).run();
    expect((await get(app, url + "&format=csv", coachCookie)).body).not.toContain("100,0 %");
  } finally {
    await w.app.close();
  }
});

it("generates once on opt-in, keeps previous PDF on error and allows an admin to retry", async () => {
  const w = await adminWorld();
  try {
    const { db, app, seasonId, coachCookie, adminCookie, today } = w;
    const old = uuidv7();
    db.insert(seasons)
      .values({
        id: old,
        label: "Avant",
        startDate: addDays(today, -460),
        endDate: addDays(today, -105),
        status: "closed",
      })
      .run();
    await scheduledReports(db);
    expect(db.select().from(reportJobs).all()).toHaveLength(0);
    const path = "/api/reports/settings";
    await post(app, path, { action: "schedule", enabled: true }, adminCookie);
    await scheduledReports(db);
    const first = db.select().from(reportJobs).all();
    expect(first).toHaveLength(2);
    await scheduledReports(db);
    expect(db.select().from(reportJobs).all()).toEqual(first);
    const job = first.find((j) => j.seasonId === seasonId)!;
    const link = "/api/reports/archive?id=" + job.id;
    expect((await get(app, link, coachCookie)).statusCode).toBe(403);
    expect((await get(app, link, adminCookie)).body).toMatch(/^%PDF/);
    db.insert(timesheets)
      .values({ coachId: w.coach.id, month: job.period, revision: uuidv7(), payload: "{}" })
      .run();
    await generate(db, seasonId, job.period);
    const failed = db.select().from(reportJobs).where(eq(reportJobs.id, job.id)).get()!;
    expect(failed.error).toBeTruthy();
    expect(failed.pdf).toBe(job.pdf);
    db.delete(timesheets).where(eq(timesheets.coachId, w.coach.id)).run();
    const result = await post(
      app,
      path,
      { action: "generate", seasonId, period: job.period },
      adminCookie,
    );
    expect(reportOptions.parse(result.json()).jobs.find((j) => j.id === job.id)?.error).toBeNull();
  } finally {
    await w.app.close();
  }
});
