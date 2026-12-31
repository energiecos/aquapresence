import { readFileSync } from "node:fs";
import { addDays, TRIAL_LIMIT, trialsSchema, uuidv7, type Permission } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  attendance,
  auditLog,
  enrollments,
  groups,
  sessions,
  swimmers,
  trash,
  trials,
  userDelegations,
} from "../db/schema.js";
import { addUser, adminWorld, get, login, patch, post } from "../test-utils.js";

type World = Awaited<ReturnType<typeof adminWorld>>;

/** « Poissons » is led by `coach` (coach2 replaces); « Dauphins » by `lead`; `boss` is the president. */
async function trialWorld() {
  const w = await adminWorld();
  const lead = await addUser(w.db, "lead");
  const boss = await addUser(w.db, "boss");
  w.db
    .insert(userDelegations)
    .values({
      userId: boss.id,
      grants: { staffProfile: "president", permissions: ["trials"] satisfies Permission[] },
    })
    .run();
  const dolphins = uuidv7();
  const now = new Date().toISOString();
  w.db
    .insert(groups)
    .values({
      id: dolphins,
      name: "Dauphins",
      coachIds: [lead.id],
      color: "#ff8800",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  const cookies = {
    coach: w.coachCookie,
    coach2: await login(w.app, "coach2"),
    lead: await login(w.app, "lead"),
    boss: await login(w.app, "boss"),
    admin: w.adminCookie,
  };
  const card = (id: string) => w.db.select().from(swimmers).where(eq(swimmers.id, id)).get()!;
  const add = (who: keyof typeof cookies, input: object, groupId = w.groupId) => {
    const id = uuidv7();
    const body = { id, groupId, firstName: "Jean", lastName: "Dupont", ...input };
    return post(w.app, "/api/swimmers", body, cookies[who]).then((res) => ({ id, res }));
  };
  /** An ordinary member, as the office creates them. */
  const member = async (firstName: string, groupId = w.groupId) => {
    const { id, res } = await add("admin", { firstName, birthDate: "2015-03-04" }, groupId);
    expect(res.statusCode, res.body).toBe(201);
    return id;
  };
  const act = async (who: keyof typeof cookies, id: string, body: object, status = 200) => {
    const res = await post(w.app, "/api/trials/" + id, body, cookies[who]);
    expect(res.statusCode, res.body).toBe(status);
    return res.json();
  };
  const board = async (who: keyof typeof cookies) =>
    trialsSchema.parse((await get(w.app, "/api/trials", cookies[who])).json());
  const synced = async (who: keyof typeof cookies, id: string) =>
    (await get(w.app, "/api/sync/bootstrap", cookies[who]))
      .json()
      .swimmers.find((s: { id: string }) => s.id === id);
  return { ...w, lead, boss, dolphins, cookies, card, add, member, act, board, synced };
}
const mark = (w: World, swimmerId: string, days: number, groupId = w.groupId) => {
  const id = w.addSession(days, { groupId, coachId: w.coach.id, status: "done" });
  w.db
    .insert(attendance)
    .values({
      sessionId: id,
      swimmerId,
      status: "present",
      updatedBy: w.coach.id,
      updatedAt: new Date().toISOString(),
    })
    .run();
  return id;
};

it("keeps a coach's new swimmer on trial until the lead coach and the president agree", async () => {
  const w = await trialWorld();
  try {
    const direct = await w.member("Membre");
    expect((await w.synced("coach", direct)).trial).toBeUndefined();

    // Even an app that knows nothing about trials, or says the contrary, creates one.
    const { id, res } = await w.add("coach2", { trial: false });
    expect(res.statusCode, res.body).toBe(201);
    expect((await w.synced("coach", id)).trial).toBe(true);
    const mine = (await w.board("coach")).trials;
    expect(mine).toMatchObject([
      {
        id,
        group: "Poissons",
        from: null,
        proposedBy: "coach2",
        lead: "coach",
        leadBy: null,
        officeBy: null,
        can: { approve: true, force: false, refuse: true },
      },
    ]);
    expect((await w.board("lead")).trials).toEqual([]);
    expect((await w.board("coach2")).trials[0]!.can).toEqual({
      approve: false, // a replacement of the team is not its lead coach
      force: false,
      refuse: true, // the author
    });
    const signal = async (who: "coach" | "coach2" | "boss") =>
      (await get(w.app, "/api/signals", w.cookies[who])).json().trial;
    expect([await signal("coach"), await signal("coach2"), await signal("boss")]).toEqual([
      expect.stringMatching(/./),
      "",
      expect.stringMatching(/./),
    ]);

    await w.act("coach2", id, { action: "approve" }, 403);
    await w.act("lead", id, { action: "approve" }, 403);
    await w.act("coach", id, { action: "force", groupId: w.dolphins }, 403);
    // Neither another list nor a plain move gets around the approval.
    const move = await patch(
      w.app,
      "/api/swimmers/" + id,
      { groupId: w.dolphins },
      w.cookies.admin,
    );
    expect(move.statusCode).toBe(409);

    expect(await w.act("coach", id, { action: "approve" })).toEqual({ done: false });
    expect(await signal("coach")).toBe("");
    await w.act("coach", id, { action: "approve" }, 403); // once is enough, and not for the office
    expect((await w.board("boss")).trials).toMatchObject([
      { leadBy: "coach", officeBy: null, can: { approve: true, force: true, refuse: true } },
    ]);
    const before = w.card(id).updatedAt;
    expect(await w.act("boss", id, { action: "approve" })).toEqual({ done: true });
    expect(w.card(id).updatedAt > before).toBe(true); // or the phones would keep it on trial
    expect((await w.synced("coach", id)).trial).toBeUndefined();
    expect((await w.board("admin")).trials).toEqual([]);
    await w.act("boss", id, { action: "approve" }, 404);
    expect(
      w.db
        .select()
        .from(auditLog)
        .all()
        .map((a) => a.action)
        .filter((a) => a.startsWith("trial.")),
    ).toEqual(["trial.create", "trial.approve", "trial.approve"]);
  } finally {
    await w.app.close();
  }
});

it("says when a trial waits for too long, and rings again", async () => {
  const w = await trialWorld();
  try {
    const seen = async () => (await w.board("boss")).trials[0]!;
    const signal = async () =>
      (await get(w.app, "/api/signals", w.cookies.boss)).json().trial as string;
    const { id } = await w.add("coach", {});
    for (let i = 1; i < TRIAL_LIMIT.presences; i++) mark(w, id, -i);
    expect(await seen()).toMatchObject({ presences: TRIAL_LIMIT.presences - 1, late: false });
    const first = await signal();
    mark(w, id, -TRIAL_LIMIT.presences);
    expect((await seen()).late).toBe(true);
    expect(await signal()).not.toBe(first);

    w.db.delete(attendance).run();
    expect((await seen()).late).toBe(false);
    w.db
      .update(trials)
      .set({ createdAt: addDays(w.today, -TRIAL_LIMIT.days) + "T12:00:00.000Z" })
      .run();
    expect(await seen()).toMatchObject({ presences: 0, late: true });
  } finally {
    await w.app.close();
  }
});

it("moves an undated swimmer up with the marks of the trial", async () => {
  const w = await trialWorld();
  try {
    const source = await w.member("Lina");
    const old = mark(w, source, -10);
    const up = { firstName: "x", lastName: "x", sourceId: source };
    expect((await w.add("lead", up, w.dolphins)).res.statusCode).toBe(403); // not their swimmer
    expect((await w.add("coach", up)).res.statusCode).toBe(409); // already there
    const { id, res } = await w.add("coach", up, w.dolphins); // a group outside their team
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().swimmer).toMatchObject({ trial: true });
    expect(res.body).not.toContain("2015-03-04"); // the full date stays with the office
    expect((await w.add("coach", up, w.dolphins)).res.statusCode).toBe(409); // one trial at a time
    // Archived, a trial no longer stands in the way of another one.
    const archive = (archived: boolean) =>
      patch(w.app, "/api/swimmers/" + id, { archived }, w.cookies.lead);
    expect((await archive(true)).statusCode).toBe(200);
    const again = await w.add("coach", up, w.dolphins);
    expect(again.res.statusCode).toBe(201);
    await w.act("coach", again.id, { action: "refuse" });
    expect((await archive(false)).statusCode).toBe(200);
    expect(w.card(id)).toMatchObject({ firstName: "Lina", birthDate: "2015-03-04" });
    expect((await w.synced("lead", id)).trial).toBe(true);
    const tried = mark(w, id, -1, w.dolphins);

    expect((await w.board("lead")).trials).toMatchObject([
      { id, from: { group: "Poissons" }, presences: 1, lead: "lead" },
    ]);
    // The office first, then the lead coach: the order does not matter.
    expect(await w.act("boss", id, { action: "approve" })).toEqual({ done: false });
    expect(await w.act("lead", id, { action: "approve" })).toEqual({ done: true });
    expect(w.card(source)).toMatchObject({ groupId: w.dolphins, archived: false });
    expect(w.card(id).deletedAt).not.toBeNull();
    expect(
      w.db
        .select({ session: attendance.sessionId, swimmer: attendance.swimmerId })
        .from(attendance)
        .all()
        .sort((a, b) => a.session.localeCompare(b.session)),
    ).toEqual(
      [old, tried].sort().map((session) => ({ session, swimmer: source })), // nothing lost
    );
    expect(w.db.select().from(trials).all()).toEqual([]);
  } finally {
    await w.app.close();
  }
});

it("ends the dated registration and follows it in the new group", async () => {
  const w = await trialWorld();
  try {
    const source = await w.member("Noé");
    const personId = uuidv7();
    const period = {
      seasonId: w.seasonId,
      startDate: addDays(w.today, -50),
      endDate: addDays(w.today, 100),
    };
    w.db
      .insert(enrollments)
      .values({ swimmerId: source, personId, ...period, days: [2, 4] })
      .run();
    mark(w, source, -3);
    const { id } = await w.add("coach", { sourceId: source }, w.dolphins);
    mark(w, id, -5, w.dolphins);
    await w.act("boss", id, { action: "force", groupId: w.groupId }, 409); // their own group
    // The president alone may decide, without waiting for the lead coach.
    expect(await w.act("boss", id, { action: "force", groupId: w.dolphins })).toEqual({
      done: true,
    });
    const rows = w.db.select().from(enrollments).all();
    expect(rows.find((e) => e.swimmerId === source)).toEqual({
      swimmerId: source,
      personId,
      ...period,
      endDate: addDays(w.today, -1),
      days: [2, 4],
    });
    expect(rows.find((e) => e.swimmerId === id)).toEqual({
      swimmerId: id,
      personId,
      ...period,
      startDate: addDays(w.today, -5), // the first trial session is part of it
      days: null,
    });
  } finally {
    await w.app.close();
  }
});

it("links a namesake, forces another group and bins a refused trial", async () => {
  const w = await trialWorld();
  try {
    const known = await w.member("Jean");
    // The coach of the other group does not see « Jean Dupont » of the Poissons: they type the name.
    const { id } = await w.add("lead", {}, w.dolphins);
    expect((await w.board("lead")).trials[0]!.namesakes).toEqual([]);
    expect((await w.board("boss")).trials[0]!.namesakes).toEqual([
      { id: known, group: "Poissons" },
    ]);
    await w.act("lead", id, { action: "link", sourceId: known }, 403);
    expect(await w.act("boss", id, { action: "link", sourceId: known })).toEqual({ done: false });
    expect((await w.board("boss")).trials[0]).toMatchObject({
      from: { group: "Poissons" },
      namesakes: [],
    });
    expect(w.card(id).birthDate).toBe("2015-03-04");

    // Refused: the swimmer simply stays in their group.
    await w.act("coach", id, { action: "refuse" }, 403);
    expect(await w.act("lead", id, { action: "refuse" })).toEqual({ done: true });
    expect(w.card(id).deletedAt).not.toBeNull();
    expect(w.card(known)).toMatchObject({ groupId: w.groupId, deletedAt: null });
    expect(w.db.select().from(trash).get()?.targetId).toBe(id);
    expect(w.db.select().from(trials).all()).toEqual([]);

    const other = await w.add("coach", { firstName: "Zoé" });
    expect(await w.act("admin", other.id, { action: "force", groupId: w.dolphins })).toEqual({
      done: true,
    });
    expect(w.card(other.id).groupId).toBe(w.dolphins);

    // No lead coach any more: the office decides alone.
    const last = await w.add("coach", { firstName: "Tom" });
    w.db.update(groups).set({ coachIds: [] }).where(eq(groups.id, w.groupId)).run();
    expect((await w.board("boss")).trials[0]!.lead).toBeNull();
    expect(await w.act("boss", last.id, { action: "approve" })).toEqual({ done: true });

    // An administrator can ask for a trial too, and its card counts nowhere as a member file.
    const asked = await w.add("admin", { firstName: "Ana", trial: true });
    expect(w.db.select().from(trials).get()?.swimmerId).toBe(asked.id);
    const files = (await get(w.app, "/api/admin/files", w.cookies.admin)).json().members;
    expect(files.map((m: { id: string }) => m.id)).not.toContain(asked.id);
    expect((await get(w.app, "/api/admin/overview", w.cookies.admin)).json().trials).toBe(1);
    expect(w.db.select().from(sessions).all()).toEqual([]);
  } finally {
    await w.app.close();
  }
});

it("the update gives the presidents already in place the right to approve", async () => {
  const w = await adminWorld();
  try {
    const grants = {
      president: { staffProfile: "president", permissions: ["payroll"] },
      bare: { staffProfile: "president" },
      partial: { staffProfile: "president", permissions: ["planning"], grantGroups: [w.groupId] },
      sports: { staffProfile: "sports", permissions: ["planning"] },
    } as const;
    const ids = new Map<string, string>();
    for (const [name, grant] of Object.entries(grants)) {
      const { id } = await addUser(w.db, name);
      ids.set(id, name);
      w.db.$client
        .prepare("INSERT INTO user_delegations (user_id, grants) VALUES (?, ?)")
        .run(id, JSON.stringify(grant));
    }
    const sql = readFileSync(
      new URL("../db/migrations/0034_trials.sql", import.meta.url),
      "utf8",
    ).split("--> statement-breakpoint");
    w.db.$client.exec(sql.at(-1)!);
    const after = Object.fromEntries(
      w.db
        .select()
        .from(userDelegations)
        .all()
        .map((d) => [ids.get(d.userId), d.grants]),
    );
    expect(after).toEqual({
      ...grants,
      president: { staffProfile: "president", permissions: ["payroll", "trials"] },
      bare: { staffProfile: "president", permissions: ["trials"] },
    });
  } finally {
    await w.app.close();
  }
});
