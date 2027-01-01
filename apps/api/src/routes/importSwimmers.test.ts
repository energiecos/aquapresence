import {
  MAX_IMPORT_ROWS,
  importSwimmersResponse,
  uuidv7,
  type ImportRow,
} from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { auditLog, groups, swimmers } from "../db/schema.js";
import { adminWorld, get, patch, post, put } from "../test-utils.js";

const url = "/api/admin/swimmers/import";
const member: ImportRow = {
  line: 2,
  firstName: "Élodie",
  lastName: "Du Pont",
  group: "",
  birth: "",
};

async function setup() {
  const w = await adminWorld();
  const send = (payload: object) => post(w.app, url, payload, w.adminCookie);
  const review = async (rows: ImportRow[], defaultGroupId?: string) => {
    const result = await send({ rows, defaultGroupId });
    expect(result.statusCode).toBe(200);
    return importSwimmersResponse.parse(result.json());
  };
  return { ...w, review, send };
}

describe("admin CSV import", () => {
  it("restricts preview and creation to admins, including direct requests", async () => {
    const w = await setup();
    const input = { rows: [member], defaultGroupId: w.groupId };
    expect((await post(w.app, url, input)).statusCode).toBe(401);
    expect((await post(w.app, url, input, w.coachCookie)).statusCode).toBe(403);
    expect((await w.send({ rows: [] })).statusCode).toBe(400);
    expect((await w.send({ rows: Array(MAX_IMPORT_ROWS + 1).fill(member) })).statusCode).toBe(400);
    expect((await w.send({ ...input, confirmation: "0".repeat(64) })).statusCode).toBe(409);
    expect(w.db.select().from(swimmers).all()).toHaveLength(0);
  });

  it("accepts a full file and records every mark of a large imported group", async () => {
    const w = await setup();
    const rows = Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => ({
      ...member,
      lastName: `Exemple ${i}`,
      line: i + 2,
    }));
    const { confirmation } = await w.review(rows, w.groupId);
    const result = await w.send({ rows, defaultGroupId: w.groupId, confirmation });
    expect(result.json().created).toBe(MAX_IMPORT_ROWS);
    const sessionId = w.addSession(0, { coachId: w.coach.id });
    const entries = w.db
      .select({ id: swimmers.id })
      .from(swimmers)
      .all()
      .map(({ id }) => ({
        swimmerId: id,
        status: "present",
        updatedAt: new Date().toISOString(),
      }));
    const call = await put(
      w.app,
      `/api/sessions/${sessionId}/attendance`,
      { entries },
      w.coachCookie,
    );
    expect(call.json().attendance).toHaveLength(MAX_IMPORT_ROWS);
  });

  it("previews, confirms in one transaction, preserves homonyms and prevents accidental repeats", async () => {
    const w = await setup();
    const group = await post(
      w.app,
      "/api/admin/groups",
      { name: "Les Étoiles", color: "#345678" },
      w.adminCookie,
    );
    const groupId = group.json().group.id;
    const rows = [
      member,
      { ...member, line: 3, firstName: "elodie ", lastName: " DU  PONT" },
      { ...member, line: 4, group: "les etoiles", birth: "29/02/2012" },
      { ...member, line: 5, group: "Les Étoiles", birth: "2012-02-20" },
      { ...member, line: 6, group: "Les Étoiles", birth: "2012" },
      { ...member, line: 7, firstName: "Alix", birth: "2015" },
    ];
    const preview = await w.review(rows, w.groupId);
    expect(preview.results.map((r) => r.status)).toEqual([
      "ready",
      "duplicate",
      "ready",
      "ready",
      "duplicate",
      "ready",
    ]);
    expect(preview.confirmation).toBeTruthy();
    expect(preview.results[2]?.message).toContain("autre groupe");
    expect(w.db.select().from(swimmers).all()).toHaveLength(0);
    const input = { rows, defaultGroupId: w.groupId, confirmation: preview.confirmation };
    const result = await w.send(input);
    expect(result.json().created).toBe(4);
    expect(w.db.select().from(swimmers).all()).toMatchObject([
      { firstName: member.firstName, groupId: w.groupId, birthDate: null, birthYear: null },
      { groupId, birthDate: "2012-02-29", birthYear: 2012 },
      { groupId, birthDate: "2012-02-20", birthYear: 2012 },
      { groupId: w.groupId, birthDate: null, birthYear: 2015 },
    ]);
    expect((await w.send(input)).statusCode).toBe(409);
    const repeated = await w.review(rows, w.groupId);
    expect(repeated.results.every((r) => r.status === "duplicate")).toBe(true);
    expect(repeated.confirmation).toBeUndefined();
    const logs = w.db
      .select()
      .from(auditLog)
      .all()
      .filter((a) => a.action === "swimmer.create");
    expect(logs).toHaveLength(4);
    expect(logs.every((a) => a.userId === w.admin.id && a.payloadJson?.includes("csv"))).toBe(true);
    expect(JSON.stringify(logs)).not.toMatch(/2012-02-29|Élodie/);
  });

  it("blocks malformed names, formulas, future and impossible dates, missing or ambiguous groups", async () => {
    const w = await setup();
    const missing = await w.review([member]);
    expect(missing.results[0].status).toBe("error");
    const now = new Date().toISOString();
    w.db
      .insert(groups)
      .values([
        {
          id: uuidv7(),
          name: "POISSONS",
          color: "#123456",
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: uuidv7(),
          name: "Méduses",
          color: "#345678",
          archived: true,
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run();
    const rows = [
      member,
      { ...member, firstName: "  " },
      { ...member, lastName: "=CMD()" },
      { ...member, lastName: "L".repeat(101) },
      { ...member, birth: "31/02/2017" },
      { ...member, birth: "00/99/2017" },
      { ...member, birth: "2099-12-31" },
      { ...member, group: "Poissons" },
      { ...member, group: "Méduses" },
      { ...member, group: "=FORMULE()" },
    ];
    const preview = await w.review(rows, w.groupId);
    expect(preview.results[0].status).toBe("ready");
    expect(preview.results.slice(1).every((r) => r.status === "error")).toBe(true);
    expect(preview.confirmation).toBeUndefined();
    expect(
      (await w.send({ rows, defaultGroupId: w.groupId, confirmation: "a".repeat(64) })).statusCode,
    ).toBe(409);
    expect(w.db.select().from(swimmers).all()).toHaveLength(0);
  });

  it("creates missing groups once alongside existing groups and ignores repeat imports", async () => {
    const w = await setup();
    const rows = ["Poissons", "Jeunes confirmés", "jeunes  CONFIRMES", "Seniors loisirs"].map(
      (group, i) => ({ ...member, group, line: i + 2, firstName: "Lou" + i }),
    );
    const preview = await w.review(rows);
    expect(preview.newGroups).toEqual(["Jeunes confirmés", "Seniors loisirs"]);
    expect(w.db.select().from(groups).all()).toHaveLength(1);
    const result = await w.send({ rows, confirmation: preview.confirmation });
    expect(result.json().created).toBe(4);
    const roster = w.db.select().from(swimmers).all();
    expect(roster[0]?.groupId).toBe(w.groupId);
    expect(roster[1]?.groupId).toBe(roster[2]?.groupId);
    expect(w.db.select().from(groups).all()).toHaveLength(3);
    expect((await w.review(rows)).confirmation).toBeUndefined();
  });
  it("adds a missing emergency contact to an existing card, never replaces one", async () => {
    const w = await setup();
    const row = { ...member, contact: "Anne, mère", phone: "612345678" };
    const named = (firstName: string, o: object = {}) => ({ ...row, firstName, ...o });
    const first = [member, { ...member, firstName: "Paul" }, named("Ana")];
    const { confirmation } = await w.review(first, w.groupId);
    await w.send({ rows: first, defaultGroupId: w.groupId, confirmation });
    const cards = () =>
      Object.fromEntries(
        w.db
          .select()
          .from(swimmers)
          .all()
          .map((s) => [s.firstName, s.emergency]),
      );
    const contact = { name: "Anne, mère", phone: "0612345678" }; // the zero lost by the spreadsheet
    expect(cards()).toEqual({ Élodie: null, Paul: null, Ana: contact });

    const rows = [
      row,
      row,
      { ...member, firstName: "Paul" },
      named("Ana"),
      named("Ana", { phone: "0699999999" }),
      named("Nouveau"),
    ];
    const preview = await w.review(rows, w.groupId);
    expect(preview.results.map((r) => [r.status, r.contact?.phone])).toEqual([
      ["update", contact.phone],
      ["duplicate", undefined],
      ["duplicate", undefined],
      ["duplicate", undefined],
      ["duplicate", undefined],
      ["ready", contact.phone],
    ]);
    expect(preview.results[4]?.message).toContain("autre contact");
    const input = { rows, defaultGroupId: w.groupId, confirmation: preview.confirmation };
    expect((await w.send(input)).json()).toMatchObject({ created: 1, updated: 1 });
    expect(cards()).toEqual({ Élodie: contact, Paul: null, Ana: contact, Nouveau: contact });
    expect((await w.send(input)).statusCode).toBe(409);
    const log = JSON.stringify(w.db.select().from(auditLog).all());
    expect(log).toContain("emergency");
    expect(log).not.toMatch(/Anne|612345678/);

    // Contacts alone are worth an import; half a contact or a formula is refused.
    const only = [{ ...row, firstName: "Paul" }];
    const alone = await w.review(only, w.groupId);
    expect(alone.confirmation).toBeTruthy();
    for (const bad of [{ phone: "" }, { contact: "" }, { phone: "12" }, { contact: "=CMD()" }]) {
      const res = await w.review([{ ...only[0]!, ...bad }], w.groupId);
      expect(res.results[0]?.status, JSON.stringify(bad)).toBe("error");
    }
  });

  it("reaches the active card when a former one has the same name", async () => {
    const w = await setup();
    const add = async () => {
      const id = uuidv7();
      const { firstName, lastName } = member;
      await post(
        w.app,
        "/api/swimmers",
        { id, groupId: w.groupId, firstName, lastName },
        w.adminCookie,
      );
      return id;
    };
    const old = await add();
    await patch(w.app, "/api/swimmers/" + old, { archived: true }, w.adminCookie);
    await add();
    const rows = [{ ...member, contact: "Anne", phone: "06 12 34 56 78" }];
    expect((await w.review(rows, w.groupId)).results[0]?.status).toBe("update");
    await add(); // two active cards: the office must choose
    expect((await w.review(rows, w.groupId)).results[0]?.message).toContain("Plusieurs fiches");
  });

  it("rechecks a changed file or group and rolls back a failed insert", async () => {
    const w = await setup();
    const rows = [
      { ...member, group: "Poissons" },
      { ...member, group: "Nouveau groupe", firstName: "Alex" },
    ];
    const { confirmation } = await w.review(rows);
    expect((await w.send({ rows: rows.slice(0, 1), confirmation })).statusCode).toBe(409);
    w.db.$client.exec(
      "CREATE TRIGGER reject_second BEFORE INSERT ON swimmers WHEN NEW.first_name = 'Alex' BEGIN SELECT RAISE(ABORT, 'test'); END",
    );
    expect((await w.send({ rows, confirmation })).statusCode).toBe(500);
    expect(w.db.select().from(groups).all()).toHaveLength(1);
    w.db.update(groups).set({ archived: true }).run();
    expect((await w.send({ rows, confirmation })).statusCode).toBe(409);
    expect(w.db.select().from(swimmers).all()).toHaveLength(0);
    expect(
      w.db
        .select()
        .from(auditLog)
        .all()
        .some((a) => a.action === "swimmer.create"),
    ).toBe(false);
  });

  it("keeps full dates private in lists, offline bootstrap, direct edits and sync mutations", async () => {
    const w = await setup();
    const rows = [{ ...member, birth: "12/4/2010", group: "Poissons" }];
    const { confirmation } = await w.review(rows);
    expect((await w.send({ rows, confirmation })).json().created).toBe(1);
    const { id } = w.db.select().from(swimmers).get()!;
    const path = `/api/swimmers/${id}`;
    const endpoint = "/api/sync/bootstrap";
    expect((await get(w.app, endpoint, w.coachCookie)).json().swimmers[0]).toMatchObject({
      birthDate: null,
      birthDatePrivate: true,
      birthYear: 2010,
    });
    expect((await get(w.app, endpoint, w.adminCookie)).json().swimmers[0].birthDate).toBe(
      "2010-04-12",
    );
    const edit = (body: object, cookie = w.coachCookie) => patch(w.app, path, body, cookie);
    expect((await edit({ firstName: "Lou" })).json().swimmer.birthDate).toBeNull();
    expect((await edit({ birthDate: null })).statusCode).toBe(403);
    expect((await edit({ birthYear: 2013 })).statusCode).toBe(409);
    const pushed = await post(
      w.app,
      "/api/sync/push",
      {
        mutations: [
          {
            id: uuidv7(),
            type: "swimmer.update",
            clientUpdatedAt: new Date().toISOString(),
            payload: { swimmerId: id, birthDate: "2010-01-01" },
          },
        ],
      },
      w.coachCookie,
    );
    expect(pushed.json().rejected[0].code).toBe("FORBIDDEN");
    expect(w.db.select().from(swimmers).get()?.birthDate).toBe("2010-04-12");
    expect((await edit({ birthDate: "2012-99-99" }, w.adminCookie)).statusCode).toBe(400);
    expect(
      (await edit({ birthDate: "2012-04-13", birthYear: 2013 }, w.adminCookie)).statusCode,
    ).toBe(400);
    expect((await edit({ birthDate: "2012-04-13" }, w.adminCookie)).json().swimmer.birthYear).toBe(
      2012,
    );
    expect(
      (await edit({ birthDate: null, birthYear: 2014 }, w.adminCookie)).json().swimmer,
    ).toMatchObject({
      birthDate: null,
      birthYear: 2014,
    });
    await edit({ archived: true });
    const archived = await w.review([{ ...member, firstName: "Lou" }], w.groupId);
    expect(archived.results[0]).toMatchObject({
      status: "duplicate",
      message: expect.stringContaining("archivé"),
    });
  });
});
