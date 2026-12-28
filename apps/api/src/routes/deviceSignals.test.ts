import { it, expect } from "vitest";
import { uuidv7, parisToUtcIso } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, get } from "../test-utils.js";
import { communications, sessions, groups } from "../db/schema.js";
import { signals } from "../services/deviceSignals.js";
import { toUser } from "../services/auth.js";
it("limits reminders, missed calls and closures to actual assignments without sending any names", async () => {
  const w = await adminWorld();
  try {
    const { db, coach, app, today } = w;
    const user = toUser(coach, db);
    const read = (time: string) => signals(db, user, new Date(parisToUtcIso(today, time)));
    const id = w.addSession(0, { coachId: coach.id, location: "Confidentiel" });
    w.addSession(-1, { coachId: w.coach2.id });
    expect(read("09:29").reminder).toBe("");
    expect(read("09:30").reminder).toBeTruthy();
    expect(read("09:30").times.reminder).toBe(today + "T10:00");
    expect(read("10:45").missed).toBe("");
    expect(read("11:00").missed).toBeTruthy();
    db.update(sessions).set({ status: "done" }).where(eq(sessions.id, id)).run();
    expect(read("11:00").missed).toBe("");
    db.update(sessions)
      .set({ status: "cancelled", facilityClosed: true })
      .where(eq(sessions.id, id))
      .run();
    expect(read("10:00")).toMatchObject({ reminder: "", missed: "" });
    expect(read("10:00").closed).toBeTruthy();
    const result = await get(app, "/api/signals", w.coachCookie);
    expect(result.body).not.toContain("Confidentiel");
    expect(result.body).not.toContain(id);
    db.update(groups).set({ coachIds: [] }).where(eq(groups.id, w.groupId)).run();
    expect(read("10:00").closed).toBe("");
    expect((await get(app, "/api/signals")).statusCode).toBe(401);
  } finally {
    await w.app.close();
  }
});

it("detects a new revision even when the unread count stays the same and hides private messages", async () => {
  const w = await adminWorld();
  try {
    const { db, coach, app } = w;
    const createdAt = new Date().toISOString();
    const id = uuidv7();
    db.insert(communications)
      .values({
        id,
        authorId: w.admin.id,
        kind: "private",
        body: "Secret",
        createdAt,
        updatedAt: createdAt,
      })
      .run();
    const read = async () => await get(app, "/api/signals", w.coachCookie);
    expect((await read()).json().message).toBe("");
    db.update(communications)
      .set({ kind: "group", groupId: w.groupId })
      .where(eq(communications.id, id))
      .run();
    const before = await read();
    expect(before.json().message).toBeTruthy();
    expect(before.body).not.toContain("Secret");
    db.update(communications)
      .set({ updatedAt: new Date(Date.parse(createdAt) + 2000).toISOString() })
      .where(eq(communications.id, id))
      .run();
    expect((await read()).json().message).not.toBe(before.json().message);
    expect((await read()).body).not.toContain(coach.id);
  } finally {
    await w.app.close();
  }
});
