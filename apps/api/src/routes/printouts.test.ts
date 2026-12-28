import { addDays, uuidv7, weekRange } from "@aquapresence/shared";
import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { attendance, groups, swimmers } from "../db/schema.js";
import { adminWorld, get, login, addUser } from "../test-utils.js";

const pages = async (body: Buffer) => (await PDFDocument.load(body)).getPageCount();

it("prints the roll call for the team only, on as many pages as needed", async () => {
  const w = await adminWorld();
  try {
    const now = new Date().toISOString();
    const people = Array.from({ length: 45 }, (_, i) => ({
      id: uuidv7(),
      groupId: w.groupId,
      // Out of the PDF font's range, and far too long for the column: must neither fail nor overflow.
      firstName: i ? `Prénom${i}` : "Łukasz 🐬",
      lastName: i === 1 ? "de la Très-Longue-Particule ".repeat(3) : `Nőm${i}`,
      createdAt: now,
      updatedAt: now,
    }));
    w.db.insert(swimmers).values(people).run();
    const id = w.addSession(0, { coachId: w.coach.id, location: "Bassin A" });
    const path = `/api/sessions/${id}/sheet.pdf`;
    w.db
      .insert(attendance)
      .values({
        sessionId: id,
        swimmerId: people[0]!.id,
        status: "excuse",
        comment: "Rhume",
        updatedAt: now,
        updatedBy: w.coach.id,
      })
      .run();
    const res = await get(w.app, path, w.coachCookie);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.headers["content-disposition"]).toContain(`appel-Poissons-${w.today}.pdf`);
    expect(await pages(res.rawPayload)).toBe(2);

    await addUser(w.db, "autre");
    const outsider = await login(w.app, "autre");
    expect((await get(w.app, path, outsider)).statusCode).toBe(403);
    expect((await get(w.app, path)).statusCode).toBe(401);
    expect(
      (await get(w.app, `/api/sessions/${uuidv7()}/sheet.pdf`, w.adminCookie)).statusCode,
    ).toBe(404);
  } finally {
    await w.app.close();
  }
});

it("prints the week, with cancelled sessions, long days and an empty week", async () => {
  const w = await adminWorld();
  try {
    const { from } = weekRange(w.today);
    const shift = (Date.parse(from) - Date.parse(w.today)) / 864e5;
    const url = (day: string) => "/api/admin/planning.pdf?week=" + day;
    w.db
      .update(groups)
      .set({ name: "Perfectionnement adultes compétition du mercredi soir" })
      .run();
    for (let i = 0; i < 12; i++)
      w.addSession(shift, {
        startTime: `${String(8 + i).padStart(2, "0")}:00`,
        endTime: `${String(9 + i).padStart(2, "0")}:00`,
        location: "Centre aquatique, grand bassin, lignes 1 à 4",
        coachId: i % 2 ? w.coach.id : null,
        status: i === 3 ? "cancelled" : "planned",
        facilityClosed: i === 3,
      });
    const res = await get(w.app, url(w.today), w.adminCookie);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.headers["content-disposition"]).toContain(`planning-${from}.pdf`);
    expect(await pages(res.rawPayload)).toBe(2);
    const empty = await get(w.app, url(addDays(from, -70)), w.adminCookie);
    expect(await pages(empty.rawPayload)).toBe(1);
    expect((await get(w.app, "/api/admin/planning.pdf?week=x", w.adminCookie)).statusCode).toBe(
      400,
    );
  } finally {
    await w.app.close();
  }
});
