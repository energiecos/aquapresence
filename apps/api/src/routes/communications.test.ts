import { expect, it } from "vitest";
import { uuidv7, messagesResponse } from "@aquapresence/shared";
import { adminWorld, get, patch, post, login } from "../test-utils.js";
import { auditLog, groups } from "../db/schema.js";

const path = "/api/communications";
it("keeps reports, suggestions and admin replies between sender and administrators", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, adminCookie: admin, coachCookie: sender } = w;
    const other = await login(app, "coach2");
    db.update(groups)
      .set({ coachIds: [w.coach.id, w.coach2.id] })
      .run();
    const sessionId = w.addSession(0, { coachId: w.coach2.id });
    expect((await get(app, path + "?view=prive")).statusCode).toBe(401);
    expect((await get(app, path + "/pending", sender)).statusCode).toBe(403);
    for (const [kind, view] of [
      ["report", "signalements"],
      ["private", "prive"],
      ["club", "idees"],
    ] as const) {
      const result = await post(
        app,
        path,
        { body: "Détail confidentiel", kind, ...(kind === "club" ? {} : { sessionId }) },
        sender,
      );
      expect(result.statusCode, result.body).toBe(201);
      const read = async (cookie: string) =>
        messagesResponse.parse((await get(app, path + "?view=" + view, cookie)).json());
      expect((await read(other)).total).toBe(0);
      expect((await get(app, path + "/pending", admin)).json()[view]).toBe(1);
      const m = (await read(admin)).items[0]!;
      expect(m.authorId).toBe(w.coach.id);
      if (kind === "report")
        expect(m).toMatchObject({ date: w.today, startTime: "10:00", groupName: "Poissons" });
      const change = { status: "done", reply: "Réponse confidentielle", updatedAt: m.updatedAt };
      const url = path + "/" + m.id;
      expect((await patch(app, url, change, sender)).statusCode).toBe(403);
      expect((await patch(app, url, change, admin)).statusCode).toBe(200);
      expect((await patch(app, url, change, admin)).statusCode).toBe(409);
      expect((await read(sender)).items[0]).toMatchObject({ status: "done", reply: change.reply });
      expect((await read(other)).items).toHaveLength(0);
      expect((await get(app, path + "?view=" + view + "&openOnly=1", admin)).json().total).toBe(0);
    }
    // One list for every kind: the same rules, a colleague still reads none of them.
    const all = async (cookie: string) =>
      messagesResponse
        .parse((await get(app, path + "?view=tout", cookie)).json())
        .items.map((m) => m.kind)
        .sort();
    expect(await all(admin)).toEqual(["club", "private", "report"]);
    expect(await all(sender)).toEqual(["club", "private", "report"]);
    expect(await all(other)).toEqual([]);
    const shared = { kind: "group", groupId, body: "Pour toute l’équipe" };
    expect((await post(app, path, shared, sender)).statusCode).toBe(201);
    expect(await all(other)).toEqual(["group"]);
    db.update(groups)
      .set({ coachIds: [w.coach.id] })
      .run();
    expect(await all(other)).toEqual([]);
    expect(JSON.stringify(db.select().from(auditLog).all())).not.toContain("confidentiel");
    for (const body of [
      { kind: "report", body: "x" },
      { kind: "private", body: "x", authorId: w.coach2.id },
      { kind: "club", body: "  " },
      { kind: "private", body: "a".repeat(1601) },
    ])
      expect((await post(app, path, body, sender)).statusCode).toBe(400);
    expect(
      (await post(app, path, { kind: "report", sessionId: uuidv7(), body: "Incident" }, sender))
        .statusCode,
    ).toBe(404);
  } finally {
    await w.app.close();
  }
});
it("restricts transmissions to current group members and includes them on subsequent calls", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, adminCookie: admin, coachCookie: sender } = w;
    const other = await login(app, "coach2");
    db.update(groups)
      .set({ coachIds: [w.coach.id] })
      .run();
    const sessionId = w.addSession(0, { coachId: w.coach.id });
    const query = path + "?view=groupes&groupId=" + groupId + "&openOnly=1";
    const send = { kind: "group", groupId, sessionId, body: "Préparer les planches" };
    expect((await post(app, path, send, other)).statusCode).toBe(403);
    expect((await post(app, path, { ...send, groupId: uuidv7() }, admin)).statusCode).toBe(400);
    expect((await post(app, path, send, sender)).statusCode).toBe(201);
    const read = async (cookie: string) =>
      messagesResponse.parse((await get(app, query, cookie)).json());
    expect((await read(other)).items).toHaveLength(0);
    db.update(groups)
      .set({ coachIds: [w.coach.id, w.coach2.id] })
      .run();
    expect((await read(other)).items[0]?.body).toBe(send.body);
    db.update(groups)
      .set({ coachIds: [w.coach.id] })
      .run();
    expect((await read(other)).total).toBe(0);
    w.addSession(1, { coachId: w.coach2.id });
    expect((await read(other)).total).toBe(0);
    const current = (await read(admin)).items[0]!;
    expect(
      (
        await patch(
          app,
          path + "/" + current.id,
          { status: "done", reply: "", updatedAt: current.updatedAt },
          admin,
        )
      ).statusCode,
    ).toBe(200);
    expect((await read(other)).total).toBe(0);
  } finally {
    await w.app.close();
  }
});

it("separates unread counts from workflow status and never acknowledges another revision", async () => {
  const w = await adminWorld();
  try {
    const { app, coachCookie: c, adminCookie: a } = w;
    const other = await login(app, "coach2");
    const unread = async (cookie: string) =>
      (await get(app, path + "/unread", cookie)).json().prive;
    const last = async (cookie: string) =>
      (await get(app, path + "?view=prive", cookie)).json().items[0];
    const read = (cookie: string, m: { id: string; updatedAt: string }) =>
      post(app, path + "/read", [{ id: m.id, updatedAt: m.updatedAt }], cookie);
    await post(app, path, { kind: "private", body: "Bonjour" }, c);
    expect(await unread(c)).toBe(0);
    expect(await unread(other)).toBe(0);
    const m = await last(a);
    expect(m.unread).toBe(true);
    await read(other, m);
    expect(await unread(a)).toBe(1);
    await read(a, m);
    expect(await unread(a)).toBe(0);
    expect((await get(app, path + "/pending", a)).json().prive).toBe(1);
    await patch(
      app,
      path + "/" + m.id,
      { status: "done", reply: "Merci", updatedAt: m.updatedAt },
      a,
    );
    await read(c, m);
    expect(await unread(c)).toBe(1);
    expect(await unread(other)).toBe(0);
    await read(c, await last(c));
    expect(await unread(c)).toBe(0);
  } finally {
    await w.app.close();
  }
});
it("blocks cross-origin writes, protects private responses and limits repeated sends", async () => {
  const w = await adminWorld();
  try {
    const { app, coachCookie: cookie } = w;
    const payload = { kind: "private", body: "Test" };
    const bad = await app.inject({
      method: "POST",
      url: path,
      payload,
      headers: { cookie, "x-requested-with": "test", "sec-fetch-site": "same-site" },
    });
    expect(bad.statusCode).toBe(403);
    const result = await get(app, path + "/unread", cookie);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.headers["cross-origin-resource-policy"]).toBe("same-origin");
    for (let i = 0; i < 30; i++)
      expect((await post(app, path, payload, cookie)).statusCode).toBe(201);
    expect((await post(app, path, payload, cookie)).statusCode).toBe(429);
  } finally {
    await w.app.close();
  }
});
