import {
  MAX_LIBRARY,
  MAX_TRAINING_FILE,
  MAX_TRAINING_FILES,
  trainingsSchema,
  uuidv7,
} from "@aquapresence/shared";
import { expect, it } from "vitest";
import { auditLog, sessions, trainingFiles, trainings } from "../db/schema.js";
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

it("keeps documents with a training: genuine, bounded, readable by all", async () => {
  const w = await adminWorld();
  const coach2Cookie = await login(w.app, "coach2");
  try {
    const send = (id: string, name: string, payload: Buffer, cookie?: string) =>
      w.app.inject({
        method: "POST",
        url: `/api/trainings/${id}/files?name=${encodeURIComponent(name)}`,
        payload,
        headers: {
          "x-requested-with": "test",
          "content-type": "application/octet-stream",
          ...(cookie && { cookie }),
        },
      });
    const list = async () =>
      trainingsSchema.parse((await get(w.app, "/api/trainings", coach2Cookie)).json()).trainings;
    // A document alone is enough: the text may stay empty.
    const id = (
      await post(w.app, "/api/trainings", { title: "Dos", content: "" }, w.coachCookie)
    ).json().id as string;
    const pdf = Buffer.from("%PDF-1.7\nséance");

    expect((await send(id, "a.pdf", pdf)).statusCode).toBe(401);
    expect((await send(id, "a.pdf", pdf, coach2Cookie)).statusCode).toBe(403);
    for (const [name, body] of [
      ["a.html", Buffer.from("<script>")],
      ["a.pdf", Buffer.from("<script>")],
      ["a.png", pdf],
      ["a.docm", Buffer.from("PK\x03\x04")],
      ["a.constructor", Buffer.from("PK\x03\x04")],
      ["../a.pdf", pdf],
      [".pdf", pdf],
      ["pdf", pdf],
      ["a.pdf", Buffer.alloc(0)],
    ] as const)
      expect((await send(id, name, body, w.coachCookie)).statusCode, name).toBe(400);
    const big = Buffer.concat([pdf, Buffer.alloc(MAX_TRAINING_FILE)]);
    expect((await send(id, "a.pdf", big, w.coachCookie)).statusCode).toBe(413);
    expect(await list()).toMatchObject([{ content: "", files: [] }]);

    const made = await send(id, "Séance n°1.PDF", pdf, w.coachCookie);
    expect(made.statusCode, made.body).toBe(201);
    const file = `/api/training-files/${made.json().id}`;
    expect(await list()).toMatchObject([
      { files: [{ id: made.json().id, name: "Séance n°1.PDF", size: pdf.length }] },
    ]);
    const read = await get(w.app, file, coach2Cookie);
    expect(read.rawPayload.equals(pdf)).toBe(true);
    expect(read.headers).toMatchObject({
      "content-type": "application/pdf",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
    expect(read.headers["content-disposition"]).toMatch(/^attachment; .*n%C2%B01\.PDF$/);
    expect((await get(w.app, file)).statusCode).toBe(401);
    expect((await del(w, file, coach2Cookie)).statusCode).toBe(403);

    for (let i = 1; i < MAX_TRAINING_FILES; i++)
      expect((await send(id, `${i}.pdf`, pdf, w.adminCookie)).statusCode).toBe(201);
    expect((await send(id, "trop.pdf", pdf, w.adminCookie)).statusCode).toBe(409);
    expect((await del(w, file, w.coachCookie)).statusCode).toBe(200);
    expect((await get(w.app, file, w.coachCookie)).statusCode).toBe(404);

    // A session shows documents of the library, under the names the library gives them.
    const session = w.addSession(0, { coachId: w.coach.id });
    const [one, two] = (await list())[0]!.files;
    const shown = async () =>
      (await get(w.app, "/api/sync/bootstrap", coach2Cookie))
        .json()
        .sessions.find((s: { id: string }) => s.id === session).trainingFiles;
    const attach = (files: object[]) =>
      patch(w.app, `/api/sessions/${session}`, { trainingFiles: files }, w.coachCookie);
    expect(await shown()).toBeNull();
    expect(
      (await attach([{ ...one, name: "faux.pdf" }, two!, { ...two, id: uuidv7() }])).statusCode,
    ).toBe(200);
    expect(await shown()).toEqual([one, two]);
    await patch(w.app, `/api/sessions/${session}`, { notes: "Palmes" }, w.coachCookie);
    expect(await shown()).toEqual([one, two]);
    // Gone from the library, gone from the session: the phones hear of it.
    const { serverTime } = (await get(w.app, "/api/sync/bootstrap", coach2Cookie)).json();
    expect((await del(w, `/api/training-files/${one!.id}`, w.coachCookie)).statusCode).toBe(200);
    const update = await get(w.app, `/api/sync/bootstrap?since=${serverTime}`, coach2Cookie);
    expect(update.json().sessions).toMatchObject([{ id: session, trainingFiles: [two] }]);

    // The whole library is bounded too.
    w.db.update(trainingFiles).set({ size: MAX_LIBRARY }).run();
    expect((await send(id, "plein.pdf", pdf, w.coachCookie)).statusCode).toBe(409);

    // The documents go with their training, and the log never names them.
    expect((await del(w, `/api/trainings/${id}`, w.coachCookie)).statusCode).toBe(200);
    expect(w.db.select().from(trainingFiles).all()).toEqual([]);
    expect(await shown()).toEqual([]);
    const log = w.db.select().from(auditLog).all();
    expect(log.map((a) => a.action)).toEqual(
      expect.arrayContaining(["training.attach", "training.detach"]),
    );
    expect(JSON.stringify(log)).not.toContain("Séance n");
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
