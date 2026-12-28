import { trainingsSchema, uuidv7 } from "@aquapresence/shared";
import { expect, it } from "vitest";
import { auditLog, sessions, trainings } from "../db/schema.js";
import { MAX_TRAININGS } from "../services/trainings.js";
import { adminWorld, get, login, patch, post } from "../test-utils.js";

const del = (w: Awaited<ReturnType<typeof adminWorld>>, url: string, cookie: string) =>
  w.app.inject({ method: "DELETE", url, headers: { "x-requested-with": "test", cookie } });

it("shares the library with every coach, but only the author and the office change it", async () => {
  const w = await adminWorld();
  const coach2Cookie = await login(w.app, "coach2");
  try {
    const url = "/api/trainings";
    const body = { title: "  Endurance 2 000 m ", content: "400 crawl\n8 x 50 dos <b>" };
    expect((await post(w.app, url, body)).statusCode).toBe(401);
    for (const bad of [
      { title: " ", content: "x" },
      { title: "x", content: "" },
      { title: "x", content: "y".repeat(4001) },
    ])
      expect((await post(w.app, url, bad, w.coachCookie)).statusCode).toBe(400);
    const made = await post(w.app, url, { ...body, authorId: w.admin.id }, w.coachCookie);
    expect(made.statusCode, made.body).toBe(201);
    const one = `${url}/${made.json().id}`;

    const list = async (cookie: string) =>
      trainingsSchema.parse((await get(w.app, url, cookie)).json()).trainings;
    expect(await list(coach2Cookie)).toMatchObject([
      {
        title: "Endurance 2 000 m",
        content: body.content,
        authorId: w.coach.id,
        authorName: "coach",
      },
    ]);

    const next = { title: "Endurance", content: "500 crawl" };
    expect((await patch(w.app, one, next, coach2Cookie)).statusCode).toBe(403);
    expect((await del(w, one, coach2Cookie)).statusCode).toBe(403);
    expect((await patch(w.app, one, next, w.coachCookie)).statusCode).toBe(200);
    expect(
      (await patch(w.app, one, { ...next, content: "600 crawl" }, w.adminCookie)).statusCode,
    ).toBe(200);
    expect(await list(w.coachCookie)).toMatchObject([
      { content: "600 crawl", authorId: w.coach.id },
    ]);
    expect((await del(w, one, w.adminCookie)).statusCode).toBe(200);
    expect((await patch(w.app, one, next, w.coachCookie)).statusCode).toBe(404);
    expect(await list(w.coachCookie)).toEqual([]);
    const log = w.db
      .select()
      .from(auditLog)
      .all()
      .filter((a) => a.entity === "training");
    expect(log.map((a) => a.action)).toEqual([
      "training.create",
      "training.update",
      "training.update",
      "training.delete",
    ]);
    expect(JSON.stringify(log)).not.toContain("crawl");

    const now = new Date().toISOString();
    w.db
      .insert(trainings)
      .values(
        Array.from({ length: MAX_TRAININGS }, (_, i) => ({
          id: uuidv7(),
          title: `T${i}`,
          content: "x",
          authorId: w.coach.id,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();
    expect((await post(w.app, url, body, w.coachCookie)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("keeps a training on the session with the rights of its call, and syncs it", async () => {
  const w = await adminWorld();
  const coach2Cookie = await login(w.app, "coach2");
  try {
    const id = w.addSession(0, { coachId: w.coach.id });
    const url = `/api/sessions/${id}`;
    const training = "Échauffement 300 m";
    expect((await patch(w.app, url, { training }, coach2Cookie)).statusCode).toBe(403);
    expect(
      (await patch(w.app, url, { training: "x".repeat(4001) }, w.coachCookie)).statusCode,
    ).toBe(400);
    const push = (payload: object, cookie: string) =>
      post(
        w.app,
        "/api/sync/push",
        {
          mutations: [
            {
              id: uuidv7(),
              type: "session.update",
              payload: { sessionId: id, ...payload },
              clientUpdatedAt: new Date().toISOString(),
            },
          ],
        },
        cookie,
      );
    expect((await push({ training }, coach2Cookie)).json().rejected).toHaveLength(1);
    expect((await push({ training }, w.coachCookie)).json().rejected).toEqual([]);
    const seen = (await get(w.app, "/api/sync/bootstrap", coach2Cookie)).json().sessions;
    expect(seen.find((s: { id: string }) => s.id === id).training).toBe(training);
    // Another change leaves it alone; null removes it.
    await patch(w.app, url, { notes: "Palmes" }, w.coachCookie);
    expect(w.db.select().from(sessions).get()).toMatchObject({ training, notes: "Palmes" });
    await patch(w.app, url, { training: null }, w.coachCookie);
    expect(w.db.select().from(sessions).get()!.training).toBeNull();
  } finally {
    await w.app.close();
  }
});
