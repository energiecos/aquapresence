import { uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { auditLog, enrollments, groups, seasons, swimmers } from "../db/schema.js";
import { purgeEmergencyContacts } from "../services/swimmers.js";
import { adminWorld, get, patch, post } from "../test-utils.js";

const contact = { name: "Anne, mère", phone: "+33 6 00 00 00 01" };

async function world() {
  const w = await adminWorld();
  const add = async (cookie = w.adminCookie, o: object = {}) => {
    const id = uuidv7();
    const input = { id, groupId: w.groupId, firstName: "Zoé", lastName: id.slice(-6), ...o };
    return { id, res: await post(w.app, "/api/swimmers", input, cookie) };
  };
  const card = (id: string) => w.db.select().from(swimmers).where(eq(swimmers.id, id)).get()!;
  const pulled = async (cookie: string, id: string) =>
    (await get(w.app, "/api/sync/bootstrap", cookie))
      .json()
      .swimmers.find((s: { id: string }) => s.id === id);
  return { ...w, add, card, pulled };
}

it("is written by the office only and read by the team of the group only", async () => {
  const w = await world();
  try {
    expect((await w.add(w.coachCookie, { emergency: contact })).res.statusCode).toBe(403);
    const { id } = await w.add(w.adminCookie, { emergency: contact });
    expect((await w.pulled(w.coachCookie, id)).emergency).toEqual(contact);
    const url = "/api/swimmers/" + id;
    for (const emergency of [null, contact])
      expect((await patch(w.app, url, { emergency }, w.coachCookie)).statusCode).toBe(403);
    for (const phone of ["12345", "javascript:1", "06 00 00 00 01;ext=1"])
      expect(
        (await patch(w.app, url, { emergency: { ...contact, phone } }, w.adminCookie)).statusCode,
      ).toBe(400);
    // The log names the field, never the person to call.
    await patch(w.app, url, { emergency: { ...contact, name: "Paul" } }, w.adminCookie);
    const log = JSON.stringify(w.db.select().from(auditLog).all());
    expect(log).toContain("emergency");
    expect(log).not.toMatch(/Paul|Anne|00 00 01/);
    await patch(w.app, url, { archived: true }, w.adminCookie);
    expect((await w.pulled(w.coachCookie, id)).emergency).toBeNull();
    expect((await w.pulled(w.adminCookie, id)).emergency.name).toBe("Paul");
    await patch(w.app, url, { archived: false }, w.adminCookie);
    w.db
      .update(groups)
      .set({ coachIds: [w.coach2.id] })
      .run();
    expect(await w.pulled(w.coachCookie, id)).toBeUndefined();
  } finally {
    await w.app.close();
  }
});

it("follows the person to another group and disappears with a deleted card", async () => {
  const w = await world();
  try {
    const second = uuidv7();
    const now = new Date().toISOString();
    w.db
      .insert(groups)
      .values({ id: second, name: "Dauphins", color: "#112233", createdAt: now, updatedAt: now })
      .run();
    const { id } = await w.add(w.adminCookie, { emergency: contact });
    const period = { seasonId: w.seasonId, startDate: w.today, endDate: w.today };
    const res = await post(
      w.app,
      `/api/swimmers/${id}/enrollments`,
      { updatedAt: w.card(id).updatedAt, period, extra: { groupId: second, period } },
      w.adminCookie,
    );
    expect(res.statusCode, res.body).toBeLessThan(300);
    const other = w.db.select().from(swimmers).where(eq(swimmers.groupId, second)).get()!;
    expect(other.emergency).toEqual(contact);
    const changed = { ...contact, name: "Paul" };
    await patch(w.app, "/api/swimmers/" + id, { emergency: changed }, w.adminCookie);
    expect(w.card(other.id).emergency).toEqual(changed);
    await w.app.inject({
      method: "DELETE",
      url: "/api/swimmers/" + id,
      headers: { cookie: w.adminCookie, "x-requested-with": "test" },
    });
    expect(w.card(id).emergency).toBeNull();
  } finally {
    await w.app.close();
  }
});

it("is erased 30 days after the archiving or the closing, not at the end date", async () => {
  const w = await world();
  try {
    const { id: archived } = await w.add(w.adminCookie, { emergency: contact });
    const { id: dated } = await w.add(w.adminCookie, { emergency: contact });
    const { id: kept } = await w.add(w.adminCookie, { emergency: contact });
    w.db
      .insert(enrollments)
      .values({
        swimmerId: dated,
        personId: dated,
        seasonId: w.seasonId,
        startDate: "2020-01-01",
        endDate: "2020-02-01",
      })
      .run();
    await patch(w.app, "/api/swimmers/" + archived, { archived: true }, w.adminCookie);
    const later = (days: number) => new Date(Date.now() + days * 86_400_000);
    expect(purgeEmergencyContacts(w.db, later(29))).toBe(0);
    const before = w.card(archived).updatedAt;
    expect(purgeEmergencyContacts(w.db, later(31))).toBe(1);
    expect(w.card(archived).emergency).toBeNull();
    expect(w.card(archived).updatedAt > before).toBe(true);
    // The season ended long ago but is not closed: the contact must still reach the next cards.
    expect(w.card(dated).emergency).toEqual(contact);
    w.db.update(seasons).set({ status: "closed", closedAt: new Date().toISOString() }).run();
    expect(purgeEmergencyContacts(w.db, later(29))).toBe(0);
    expect(purgeEmergencyContacts(w.db, later(31))).toBe(1);
    expect(w.card(kept).emergency).toEqual(contact);
  } finally {
    await w.app.close();
  }
});
