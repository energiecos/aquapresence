import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  addDays,
  uuidv7,
  intakeBoard,
  type IntakeBoard,
  suggestIntake,
  intakeCounts,
} from "@aquapresence/shared";
import { adminWorld, get, login, post } from "../test-utils.js";
import {
  swimmers,
  groups,
  seasons,
  admissions,
  enrollments,
  capacityRules,
  seasonIntakes,
  attendance,
} from "../db/schema.js";

async function setup(n = 1, count = 1) {
  const w = await adminWorld(),
    { app, db, adminCookie, seasonId, today, admin } = w;
  const dir = mkdtempSync(join(tmpdir(), "aq-intake-"));
  vi.stubEnv("DATA_DIR", dir);
  const target = uuidv7(),
    now = new Date().toISOString();
  db.insert(seasons)
    .values({
      id: target,
      label: "S+1",
      startDate: addDays(today, 201),
      endDate: addDays(today, 565),
      status: "planned",
    })
    .run();
  const base = db.select().from(groups).get()!;
  const ids = [base.id];
  for (let i = 1; i < count; i++) {
    const id = uuidv7();
    ids.push(id);
    db.insert(groups)
      .values({ ...base, id, name: "Groupe " + i })
      .run();
  }
  for (let i = 0; i < n; i++)
    db.insert(swimmers)
      .values({
        id: uuidv7(),
        firstName: "Alice",
        lastName: "Test " + i,
        groupId: ids[i % count]!,
        birthYear: 2014,
        createdAt: now,
        updatedAt: now,
        createdBy: admin.id,
      })
      .run();
  const path = "/api/admin/intake";
  const view = async () => intakeBoard.parse((await get(app, path, adminCookie)).json());
  const send = (b: IntakeBoard, action = "save", changes: object = {}) =>
    post(
      app,
      path,
      {
        state: b.state,
        action,
        sourceId: seasonId,
        digest: b.digest,
        revision: b.revision,
        choices: b.choices,
        confirmed: true,
        ...changes,
      },
      adminCookie,
    );
  const url = "/api/admin/seasons/" + seasonId;
  const close = () => post(app, url + "/close", {}, adminCookie);
  const finish = async () => {
    await app.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  };
  return { ...w, dir, view, send, close, finish, target, path, url };
}
it("keeps opinions private, scoped to current teams and independent of office decisions", async () => {
  const w = await setup(2, 2);
  try {
    const { app, db, view, send, groupId, coachCookie, coach, coach2 } = w;
    const path = "/api/intake/advice";
    const second = await login(app, coach2.username);
    const read = async (cookie = coachCookie) => (await get(app, path, cookie)).json();
    expect(await read()).toBeNull();
    expect((await get(app, path)).statusCode).toBe(401);
    expect((await get(app, path, w.adminCookie)).statusCode).toBe(403);
    const b = await view();
    const me = b.members.find((m) => m.groupId === groupId)!;
    const other = b.members.find((m) => m.groupId !== groupId)!;
    db.update(groups).set({ coachIds: [] }).where(eq(groups.id, other.groupId)).run();
    const c = b.choices.find((c) => c.id === me.id)!;
    c.advice = "wait";
    c.decision = "move";
    c.groupId = other.groupId;
    b.choices.push({
      id: uuidv7(),
      advice: "none",
      decision: "renew",
      groupId,
      newcomer: { firstName: "Nina", lastName: "Exemple" },
    });
    expect((await send(b)).statusCode).toBe(200);
    const draft = await view();
    expect(await read()).toEqual({
      revision: draft.revision,
      target: "S+1",
      members: [
        {
          id: me.id,
          firstName: me.firstName,
          lastName: me.lastName,
          groupId,
          group: "Poissons",
          advice: "none",
        },
      ],
    });
    const submit = (revision: string | null, updates: object[], cookie = coachCookie) =>
      post(app, path, { revision, updates }, cookie);
    const edit = { id: me.id, advice: "stay" };
    expect((await submit(draft.revision, [edit, { ...edit, id: other.id }])).statusCode).toBe(403);
    expect((await submit(draft.revision, [{ ...edit, decision: "stay" }])).statusCode).toBe(400);
    expect((await submit(draft.revision, [edit, edit])).statusCode).toBe(409);
    expect((await submit(draft.revision, [edit])).statusCode).toBe(200);
    expect((await send(draft, "approve")).statusCode).toBe(409);
    expect((await submit(draft.revision, [edit])).statusCode).toBe(409);
    expect((await read(second)).members[0].advice).toBe("none");
    const rev = (await read()).revision;
    expect((await submit(rev, [{ id: me.id, advice: "leave" }], second)).statusCode).toBe(200);
    const latest = await view();
    const saved = latest.choices.find((x) => x.id === me.id)!;
    expect(saved).toMatchObject({
      ...c,
      coachAdvice: [
        { coachId: coach.id, advice: "stay" },
        { coachId: coach2.id, advice: "leave" },
      ],
    });
    expect((await send(latest, "save", { choices: b.choices })).statusCode).toBe(200);
    expect((await view()).choices).toEqual(latest.choices);
    expect(
      (await submit((await read()).revision, [{ id: me.id, advice: "none" }])).statusCode,
    ).toBe(200);
    const updated = await view();
    expect(updated.choices.find((x) => x.id === me.id)?.coachAdvice).toEqual([
      saved.coachAdvice![1],
    ]);
    db.update(groups)
      .set({ coachIds: [coach2.id] })
      .where(eq(groups.id, groupId))
      .run();
    expect(await read()).toBeNull();
    expect((await submit(updated.revision, [edit])).statusCode).toBe(409);
    expect((await send(updated, "approve")).statusCode).toBe(200);
    expect(await read(second)).toBeNull();
    expect((await submit(updated.revision, [edit], second)).statusCode).toBe(409);
  } finally {
    await w.finish();
  }
});
it("closes coach input on roster changes until the office refreshes the draft", async () => {
  const w = await setup();
  try {
    const path = "/api/intake/advice";
    await w.send(await w.view());
    const draft = await w.view();
    w.db.insert(capacityRules).values({ groupId: w.groupId, minimum: 0, maximum: 5 }).run();
    expect((await get(w.app, path, w.coachCookie)).json()).toBeNull();
    expect(
      (
        await post(
          w.app,
          path,
          {
            revision: draft.revision,
            updates: [{ id: draft.members[0]!.id, advice: "stay" }],
          },
          w.coachCookie,
        )
      ).statusCode,
    ).toBe(409);
    const refreshed = await w.view();
    expect(refreshed.choices).toEqual(draft.choices);
    await w.send(refreshed);
    expect((await get(w.app, path, w.coachCookie)).json().members).toHaveLength(1);
  } finally {
    await w.finish();
  }
});
it("saves 200 swimmers in nine groups, double approves, archives twice without replay", async () => {
  const w = await setup(200, 9);
  try {
    const { db, app, adminCookie, url, view, send, close } = w;
    const emergency = { name: "Anne, mère", phone: "06 00 00 00 01" };
    db.update(swimmers).set({ emergency }).run();
    const b = await view();
    expect(b.members).toHaveLength(200);
    expect(b.groups).toHaveLength(9);
    const original = db.select().from(swimmers).all();
    b.choices[0]!.decision = "leave";
    b.choices[1]!.decision = "wait";
    b.choices.push({
      id: uuidv7(),
      advice: "none",
      decision: "renew",
      groupId: w.groupId,
      newcomer: { firstName: "Nouvelle", lastName: "Fiche" },
    });
    expect((await send(b)).statusCode).toBe(200);
    const draft = await view();
    expect(draft.choices).toEqual(b.choices);
    expect((await close()).statusCode).toBe(409);
    expect((await send(b)).statusCode).toBe(409);
    for (let i = 0; i < 2; i++) expect((await send(draft, "approve")).statusCode).toBe(200);
    expect((await send(draft)).statusCode).toBe(409);
    expect(db.select().from(swimmers).all()).toEqual(original);
    expect(db.select().from(enrollments).all()).toHaveLength(0);
    expect(db.select().from(admissions).all()).toHaveLength(0);
    const result = await close();
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().nextSeason.id).toBe(w.target);
    expect(db.select().from(swimmers).all()).toHaveLength(399);
    expect(db.select().from(enrollments).all()).toHaveLength(399);
    expect(db.select().from(admissions).all()).toHaveLength(1);
    // 200 cards of the closed season, 198 of the next one; the newcomer has no contact yet.
    expect(
      db
        .select()
        .from(swimmers)
        .all()
        .filter((s) => s.emergency),
    ).toHaveLength(398);
    expect(db.select().from(seasonIntakes).get()!.payload).not.toContain("Nouvelle");
    expect(
      (
        await post(
          app,
          url + "/reopen",
          { activeId: w.target, closedAt: result.json().season.closedAt, reason: "Correction" },
          adminCookie,
        )
      ).statusCode,
    ).toBe(200);
    expect((await view()).state).toBe("applied");
    expect((await close()).statusCode).toBe(200);
    expect(db.select().from(enrollments).all()).toHaveLength(399);
    expect(db.select().from(admissions).all()).toHaveLength(1);
    const archives = join(w.dir, "archives"),
      folders = readdirSync(archives);
    expect(folders).toHaveLength(2);
    for (const folder of folders)
      expect(readdirSync(join(archives, folder)).some((f) => f.endsWith(".xlsx"))).toBe(true);
  } finally {
    await w.finish();
  }
});

it("refuses a coach, missing records, duplicate choices and a capacity change after approval", async () => {
  const w = await setup();
  try {
    const { db, app, path, coachCookie, send, view, close, groupId } = w;
    expect((await get(app, path, coachCookie)).statusCode).toBe(403);
    expect((await post(app, path, {}, coachCookie)).statusCode).toBe(403);
    const b = await view();
    expect((await send(b, "save", { choices: [] })).statusCode).toBe(409);
    expect((await send(b, "save", { choices: [...b.choices, ...b.choices] })).statusCode).toBe(409);
    await send(b);
    const draft = await view();
    expect((await send(draft, "approve", { confirmed: false })).statusCode).toBe(400);
    await send(draft, "approve");
    db.insert(capacityRules).values({ groupId, minimum: 0, maximum: 1 }).run();
    expect((await close()).statusCode).toBe(409);
    const stale = await view();
    expect(stale.stale).toBe(true);
    expect((await send(stale, "approve")).statusCode).toBe(409);
    stale.choices.push({
      id: uuidv7(),
      advice: "none",
      decision: "renew",
      groupId,
      newcomer: { firstName: "Ali", lastName: "Test" },
    });
    expect((await send(stale)).statusCode).toBe(200);
    expect((await send(await view(), "approve")).statusCode).toBe(409);
    expect((await send(await view(), "discard")).statusCode).toBe(200);
    expect((await view()).state).toBe("new");
    expect(db.select().from(enrollments).all()).toHaveLength(0);
  } finally {
    await w.finish();
  }
});
it("suggests a progression, respects a full group and gives priority to the coach", async () => {
  const w = await setup(2, 2);
  try {
    const id = w.db.select().from(swimmers).get()!.id;
    w.db
      .insert(attendance)
      .values({
        sessionId: w.addSession(-1, { status: "done" }),
        swimmerId: id,
        status: "retard",
        updatedBy: w.admin.id,
        updatedAt: new Date().toISOString(),
      })
      .run();
    const b = await w.view(),
      m = b.members.find((x) => x.id === id)!,
      c = b.choices.find((x) => x.id === id)!;
    const dest = b.groups.find((g) => g.id !== w.groupId)!;
    const criteria = { year: 2027, age: 12, rate: 80, destination: dest.id };
    const suggest = () => suggestIntake(m, c, criteria, intakeCounts(b, b.choices))?.decision;
    expect(m.attendance).toBe(100);
    expect(suggest()).toBe("move");
    dest.maximum = 1;
    expect(suggest()).toBe("wait");
    c.advice = "stay";
    expect(suggest()).toBe("stay");
    c.advice = "leave";
    expect(suggest()).toBe("leave");
  } finally {
    await w.finish();
  }
});
