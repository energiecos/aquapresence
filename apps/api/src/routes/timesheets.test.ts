import { it, expect } from "vitest";
import {
  addDays,
  uuidv7,
  sheetBoard,
  type SheetBoard,
  type SheetEntry,
} from "@aquapresence/shared";
import { PDFDocument } from "pdf-lib";
import { adminWorld, post, get } from "../test-utils.js";
import { userDelegations, coachRates, seasons, sessions } from "../db/schema.js";
import { eq } from "drizzle-orm";

async function setup() {
  const w = await adminWorld(),
    { app, coach, coachCookie, adminCookie, db, today } = w;
  const date = addDays(today, -1),
    key = { coachId: coach.id, month: date.slice(0, 7) };
  const query = "?" + new URLSearchParams(key);
  const path = "/api/timesheet";
  const read = async (cookie = coachCookie) =>
    sheetBoard.parse((await get(app, path + query, cookie)).json());
  const act = (b: SheetBoard, action: string, properties: object = {}, cookie = adminCookie) =>
    post(app, path, { ...key, action, confirmed: true, token: b.token, ...properties }, cookie);
  const extra: SheetEntry = {
    sessionId: null,
    date,
    label: "Réunion",
    start: "12:00",
    end: "13:00",
    originalStart: null,
    originalEnd: null,
    skip: false,
    reason: "Bureau",
  };
  const rate = () =>
    db
      .insert(coachRates)
      .values({
        id: uuidv7(),
        coachId: coach.id,
        startDate: date,
        endDate: date,
        startTime: "00:00",
        endTime: "23:59",
        cents: 2000,
      })
      .run();
  return { ...w, extra, query, read, act, path, rate };
}
it("keeps coach records private and prices simultaneous sessions once, including an extra and corrected time", async () => {
  const w = await setup();
  try {
    const { db, coach, coachCookie, act, path, app, read, rate, extra } = w;
    rate();
    for (let i = 0; i < 2; i++) w.addSession(-1, { coachId: coach.id, status: "done" });
    w.addSession(-1, { coachId: coach.id, status: "planned" });
    const b = await read();
    expect(b.sheet).toMatchObject({ state: "draft", minutes: 60, cents: 2000 });
    expect(b.sheet.entries).toHaveLength(2);
    const other = "?coachId=" + w.coach2.id + "&month=" + b.sheet.month;
    expect((await get(app, path + other, coachCookie)).statusCode).toBe(403);
    expect((await get(app, path + ".pdf" + other, coachCookie)).statusCode).toBe(403);
    expect(
      (await act(b, "save", { coachId: w.coach2.id, entries: [] }, coachCookie)).statusCode,
    ).toBe(403);
    const entries = [...b.sheet.entries, extra];
    entries[0]!.end = "11:15";
    expect((await act(b, "submit", { entries }, coachCookie)).statusCode).toBe(400);
    entries[0]!.reason = "Rangement";
    entries[1]!.reason = "Séance exceptionnelle";
    const submitted = await act(b, "submit", { entries }, coachCookie);
    expect(submitted.statusCode, submitted.body).toBe(200);
    const next = await read();
    expect(next.sheet).toMatchObject({ minutes: 135, cents: 4500, state: "submitted" });
    expect((await act(next, "approve", {}, coachCookie)).statusCode).toBe(403);
    expect((await act(next, "approve")).statusCode).toBe(200);
    expect((await act(next, "approve")).statusCode).toBe(409);
    db.update(coachRates).set({ cents: 9000 }).run();
    db.update(sessions).set({ endTime: "11:40" }).run();
    const fixed = await read();
    expect(fixed.sheet).toMatchObject({ minutes: 135, cents: 4500, state: "approved" });
    expect((await act(fixed, "lock")).statusCode).toBe(200);
    const locked = await read();
    expect((await act(locked, "save", { entries })).statusCode).toBe(409);
    expect((await act(locked, "paid", { paidOn: w.today, reference: "REG-TEST" })).statusCode).toBe(
      200,
    );
    expect((await read()).sheet).toMatchObject({
      state: "paid",
      cents: 4500,
      reference: "REG-TEST",
    });
    const pdf = await get(app, path + ".pdf" + w.query, coachCookie);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect((await PDFDocument.load(pdf.rawPayload)).getPageCount()).toBe(1);
  } finally {
    await w.app.close();
  }
});
it("requires a reason to return a sheet and a known rate to approve, and rejects changed sources", async () => {
  const w = await setup();
  try {
    const { db, act, read, extra, rate } = w;
    const entries = [extra];
    expect((await act(await read(), "submit", { entries })).statusCode).toBe(200);
    const sent = await read();
    expect(sent.sheet.missingMinutes).toBe(60);
    expect((await act(sent, "approve")).statusCode).toBe(409);
    expect((await act(sent, "return")).statusCode).toBe(400);
    rate();
    const changed = await read();
    expect(changed.changed).toBe(true);
    expect((await act(changed, "approve")).statusCode).toBe(409);
    expect((await act(changed, "return", { reason: "Taux renseigné" })).statusCode).toBe(200);
    const draft = await read();
    expect(draft.sheet).toMatchObject({ state: "draft", minutes: 60, cents: 2000 });
    db.update(coachRates).set({ cents: 2500 }).run();
    expect((await act(draft, "submit", { entries })).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("interdit au délégué son propre taux et sa validation puis refuse la double approbation", async () => {
  const w = await setup();
  try {
    const {
      app,
      db,
      coach,
      coach2,
      coachCookie: c,
      adminCookie: admin,
      extra,
      act,
      read,
      path,
    } = w;
    db.insert(userDelegations)
      .values({ userId: coach.id, grants: { permissions: ["payroll"] } })
      .run();
    const rate = {
      coachId: coach.id,
      startDate: extra.date,
      endDate: extra.date,
      startTime: "00:00",
      endTime: "23:59",
      cents: 1000,
    };
    const rates = "/api/admin/payroll/rates";
    expect((await post(app, rates, rate, c)).statusCode).toBe(403);
    expect((await post(app, rates, rate, admin)).statusCode).toBe(200);
    expect((await post(app, rates, { ...rate, coachId: coach2.id }, c)).statusCode).toBe(200);
    const id = w.addSession(-1, { coachId: coach.id, status: "done" });
    const draft = await read();
    const entries = draft.sheet.entries;
    expect((await act(draft, "submit", { entries }, c)).statusCode).toBe(400);
    entries[0]!.reason = "Renfort";
    expect((await act(draft, "submit", { entries }, c)).statusCode).toBe(200);
    const sent = await read();
    expect(sent.manager).toBe(false);
    expect((await act(sent, "approve", {}, c)).statusCode).toBe(403);
    expect((await act(sent, "approve")).statusCode).toBe(200);
    expect(
      (
        await post(
          app,
          "/api/admin/sessions/" + id + "/assign",
          { coachId: coach2.id, locked: true },
          admin,
        )
      ).statusCode,
    ).toBe(200);
    const other = async () =>
      sheetBoard.parse(
        (await get(app, path + "?coachId=" + coach2.id + "&month=" + draft.sheet.month, c)).json(),
      );
    // ACL2-1: the delegate cannot fill in a colleague's sheet; an administrator can.
    expect((await act(await other(), "save", { coachId: coach2.id, entries }, c)).statusCode).toBe(
      403,
    );
    expect(
      (await act(await other(), "submit", { coachId: coach2.id, entries }, c)).statusCode,
    ).toBe(403);
    expect(
      (await act(await other(), "submit", { coachId: coach2.id, entries }, admin)).statusCode,
    ).toBe(200);
    expect((await act(await other(), "approve", { coachId: coach2.id }, c)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("freezes rates and timesheet content once the season is closed (ACL2-3)", async () => {
  const w = await setup();
  try {
    const { app, db, coach, coachCookie, adminCookie, act, read, extra, seasonId } = w;
    const rates = "/api/admin/payroll/rates";
    const rate = {
      coachId: coach.id,
      startDate: extra.date,
      endDate: extra.date,
      startTime: "00:00",
      endTime: "23:59",
      cents: 1000,
    };
    const created = await post(app, rates, rate, adminCookie);
    expect(created.statusCode).toBe(200);
    const draft = await read();
    db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, seasonId)).run();
    const code = (r: { body: string }) => JSON.parse(r.body).error.code;
    expect(code(await post(app, rates, rate, adminCookie))).toBe("SEASON_CLOSED");
    const id = JSON.parse(created.body).rate.id as string;
    const del = await app.inject({
      method: "DELETE",
      url: rates + "/" + id,
      headers: { cookie: adminCookie, "x-requested-with": "aquapresence" },
    });
    expect(code(del)).toBe("SEASON_CLOSED");
    expect(db.select().from(coachRates).all()).toHaveLength(1);
    const entries = [{ ...extra }];
    expect(code(await act(draft, "save", { entries }, coachCookie))).toBe("SEASON_CLOSED");
  } finally {
    await w.app.close();
  }
});
