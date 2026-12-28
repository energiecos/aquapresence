import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDays, isoWeekKey, monthKey, seasonOf, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { afterAll, describe, expect, it } from "vitest";
import { attendance, auditLog, groups, seasons, swimmers, sessions } from "../db/schema.js";
import { resolveArchive } from "../services/archive.js";
import { coachStats } from "../services/stats.js";
import { adminWorld, get, login, post, put, patch } from "../test-utils.js";

const OLD = "2020-01-01T00:00:00.000Z";
const body = (res: { body: string }) => JSON.parse(res.body);
const code = (res: { body: string }) => body(res).error.code;
const frDate = (d: string) => d.split("-").reverse().join("/");

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** adminWorld + a private DATA_DIR + helpers to write swimmers and marks straight into the db. */
async function world() {
  const w = await adminWorld();
  const dir = mkdtempSync(join(tmpdir(), "aquapresence-test-"));
  dirs.push(dir);
  process.env.DATA_DIR = dir; // read at call time; tests of this file run one after another
  const addSwimmer = (firstName: string, lastName: string, groupId = w.groupId) => {
    const id = uuidv7();
    w.db
      .insert(swimmers)
      .values({ id, groupId, firstName, lastName, createdAt: OLD, updatedAt: OLD })
      .run();
    return id;
  };
  const mark = (
    sessionId: string,
    swimmerId: string,
    status: "present" | "absent" | "excuse" | "retard",
    comment: string | null = null,
  ) => {
    const row = w.db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
    if (row?.status === "planned")
      w.db.update(sessions).set({ status: "done" }).where(eq(sessions.id, sessionId)).run();
    return w.db
      .insert(attendance)
      .values({ sessionId, swimmerId, status, comment, updatedAt: OLD, updatedBy: w.coach.id })
      .run();
  };
  const range = `from=${addDays(w.today, -10)}&to=${addDays(w.today, 10)}`;
  const getAs = (url: string, cookie = w.coachCookie) => get(w.app, url, cookie);
  return { ...w, dir, addSwimmer, mark, range, getAs };
}

/** The fixed data set: 2 roll-called sessions, 1 cancelled (ignored), 1 never called (ignored). */
async function fixed() {
  const w = await world();
  const [a, b, c] = [
    w.addSwimmer("Alice", "Aubry"),
    w.addSwimmer("Bruno", "Blanc"),
    w.addSwimmer("Clara", "Colin"),
  ] as [string, string, string];
  const s1 = w.addSession(-3, { coachId: w.coach.id });
  const s2 = w.addSession(-2, { coachId: w.coach.id });
  const cancelled = w.addSession(-1, { coachId: w.coach.id, status: "cancelled" });
  w.addSession(-4, { coachId: w.coach.id }); // never called
  w.mark(s1, a, "present");
  w.mark(s1, b, "absent");
  w.mark(s1, c, "retard");
  w.mark(s2, a, "present");
  w.mark(s2, b, "excuse");
  w.mark(s2, c, "absent");
  w.mark(cancelled, a, "present"); // must not count
  return { ...w, a, b, c, s1, s2 };
}

describe("access", () => {
  it.each(["/stats", "/stats/swimmers", "/exports"])(
    "%s: 401 anonymous, open to any active coach",
    async (path) => {
      const w = await world();
      const url = `/api${path}?${w.range}`;
      expect((await get(w.app, url)).statusCode).toBe(401);
      expect((await w.getAs(url)).statusCode).toBe(200);
    },
  );

  it("validates the query", async () => {
    const w = await world();
    for (const q of [
      "from=2027-02-30&to=2027-03-01",
      "from=2020-01-01&to=2027-03-01",
      "from=2027-03-02&to=2027-03-01",
      "to=2027-03-01",
      `${w.range}&granularity=decade`,
      `${w.range}&groupId=nope`,
    ]) {
      expect((await w.getAs(`/api/stats?${q}`)).statusCode, q).toBe(400);
    }
    expect((await w.getAs(`/api/exports?${w.range}&groupIds=nope`)).statusCode).toBe(400);
    expect((await w.getAs(`/api/exports?${w.range}&format=pdf`)).statusCode).toBe(400);
  });
});

describe("stats", () => {
  it("swimmer rate = (present + retard) / roll-called, non-cancelled sessions of the group", async () => {
    const w = await fixed();
    const rows = body(await w.getAs(`/api/stats/swimmers?${w.range}`)).swimmers;
    expect(rows.map((r: { lastName: string }) => r.lastName)).toEqual(["Aubry", "Blanc", "Colin"]);
    expect(rows[0]).toMatchObject({ sessions: 2, present: 2, absent: 0, rate: 1 });
    expect(rows[1]).toMatchObject({ sessions: 2, absent: 1, excuse: 1, rate: 0 });
    expect(rows[2]).toMatchObject({ sessions: 2, retard: 1, absent: 1, rate: 0.5 });
  });

  it("a swimmer without session has no rate; a window without roll call too; filters apply", async () => {
    const w = await fixed();
    const other = uuidv7();
    w.db
      .insert(groups)
      .values({
        id: other,
        name: "Requins",
        coachIds: [w.coach.id],
        color: "#112233",
        createdAt: OLD,
        updatedAt: OLD,
      })
      .run();
    w.addSwimmer("Dora", "Dubois", other);
    const all = body(await w.getAs(`/api/stats/swimmers?${w.range}`)).swimmers;
    expect(all.find((r: { lastName: string }) => r.lastName === "Dubois")).toMatchObject({
      sessions: 0,
      rate: null,
    });
    const only = body(await w.getAs(`/api/stats/swimmers?${w.range}&groupId=${other}`)).swimmers;
    expect(only).toHaveLength(1);
    const far = body(await w.getAs(`/api/stats/swimmers?from=2000-01-01&to=2000-01-31`)).swimmers;
    expect(far.every((r: { rate: number | null }) => r.rate === null)).toBe(true);
  });

  it("reports individual regularity only in an authorized current group, also filtered by coach", async () => {
    const w = await fixed();
    const url = `/api/stats?${w.range}&granularity=week&swimmerId=${w.c}`;
    const all = body(await w.getAs(url)).buckets;
    expect(all.reduce((s: number, b: { sessions: number }) => s + b.sessions, 0)).toBe(2);
    expect(all.reduce((s: number, b: { retard: number }) => s + b.retard, 0)).toBe(1);
    expect(body(await w.getAs(url + "&coachId=" + w.coach2.id)).buckets).toEqual([]);
    expect(
      body(await w.getAs(`/api/stats/swimmers?${w.range}&coachId=${w.coach2.id}`)).swimmers[0],
    ).toMatchObject({ sessions: 0, rate: null });
    const lateEntry = w.addSwimmer("Laurent", "Petit");
    const noMarks = body(
      await w.getAs(`/api/stats?${w.range}&granularity=season&swimmerId=${lateEntry}`),
    ).buckets;
    expect(noMarks[0]).toMatchObject({ sessions: 2, present: 0, absent: 0 });
    w.db.update(groups).set({ coachIds: [] }).where(eq(groups.id, w.groupId)).run();
    expect(body(await w.getAs(url)).buckets).toEqual([]);
    expect(body(await w.getAs(url + "&groupId=" + w.groupId)).error.code).toBe("FORBIDDEN");
  });

  it("aggregates per session / season, filtered by group and coach", async () => {
    const w = await fixed();
    const season = body(await w.getAs(`/api/stats?${w.range}&granularity=season`));
    expect(season.buckets).toHaveLength(1);
    expect(season.buckets[0]).toMatchObject({
      sessions: 2,
      marks: 6,
      present: 2,
      absent: 2,
      excuse: 1,
      retard: 1,
      rate: 0.5,
    });

    const perSession = body(await w.getAs(`/api/stats?${w.range}&granularity=session`)).buckets;
    expect(perSession.map((b: { key: string }) => b.key)).toEqual([w.s1, w.s2]);
    expect(perSession.map((b: { rate: number }) => b.rate)).toEqual([0.667, 0.333]);

    expect(body(await w.getAs(`/api/stats?${w.range}&coachId=${w.coach.id}`)).buckets).toHaveLength(
      1,
    );
    expect(body(await w.getAs(`/api/stats?${w.range}&coachId=${w.coach2.id}`)).buckets).toEqual([]);
    expect((await w.getAs(`/api/stats?${w.range}&groupId=${uuidv7()}`)).statusCode).toBe(403);
  });

  it("week / month / season / year buckets agree with the shared date helpers", async () => {
    const w = await world();
    const a = w.addSwimmer("Alice", "Aubry");
    // 2027-01-01 is ISO week 2026-W53; Sunday 03-07 and Monday 03-08 straddle two weeks; Sept starts a season.
    const dates = [
      "2026-08-30",
      "2027-01-01",
      "2027-03-01",
      "2027-03-07",
      "2027-03-08",
      "2027-09-01",
      "2028-12-31",
    ];
    for (const date of dates) w.mark(w.addSession(0, { date, coachId: w.coach.id }), a, "present");
    const key = {
      week: isoWeekKey,
      month: monthKey,
      season: (d: string) => seasonOf(d).label,
      year: (d: string) => d.slice(0, 4),
    } as const;
    for (const [granularity, fn] of Object.entries(key)) {
      const res = await w.getAs(
        `/api/stats?from=2026-01-01&to=2029-01-01&granularity=${granularity}`,
      );
      const expected = [...new Set(dates.map(fn))];
      const buckets = body(res).buckets as { key: string; sessions: number }[];
      expect(
        buckets.map((b) => b.key),
        granularity,
      ).toEqual(expected);
      expect(
        buckets.map((b) => b.sessions),
        granularity,
      ).toEqual(expected.map((k) => dates.filter((d) => fn(d) === k).length));
    }
  });

  it("coach stats only follow an admin reassignment after a completed session", async () => {
    const w = await world();
    const a = w.addSwimmer("Alice", "Aubry");
    const s = w.addSession(-1, { coachId: w.coach.id });
    const call = await put(
      w.app,
      `/api/sessions/${s}/attendance`,
      { entries: [{ swimmerId: a, status: "present", updatedAt: new Date().toISOString() }] },
      w.coachCookie,
    );
    expect(call.statusCode).toBe(200);

    const coaches = () =>
      coachStats(w.db, { from: addDays(w.today, -10), to: addDays(w.today, 10) });
    expect(coaches()).toMatchObject([{ rollCallsDone: 0, rollCallsMissing: 1 }]);
    expect(body(await w.getAs(`/api/stats?${w.range}`))).toMatchObject({
      provisional: 1,
      buckets: [],
    });
    expect(body(await w.getAs(`/api/stats/swimmers?${w.range}`)).swimmers[0]).toMatchObject({
      sessions: 0,
      present: 0,
      rate: null,
    });
    expect(body(await get(w.app, "/api/admin/overview", w.adminCookie))).toMatchObject({
      presence: { rate: null },
      missingRollCalls: { count: 1, items: [{ state: "Incomplète" }] },
    });
    expect((await w.getAs(`/api/exports?format=csv&${w.range}`)).body).toContain("Incomplète");
    expect(
      (await patch(w.app, `/api/sessions/${s}`, { status: "done" }, w.coachCookie)).statusCode,
    ).toBe(200);
    expect(coaches()).toMatchObject([
      {
        displayName: "coach",
        sessions: 1,
        rollCallsDone: 1,
        rollCallsMissing: 0,
        groups: [{ name: "Poissons" }],
      },
    ]);

    const takeover = await post(
      w.app,
      `/api/sessions/${s}/takeover`,
      undefined,
      await login(w.app, "coach2"),
    );
    expect(takeover.statusCode).toBe(409);
    expect(coaches()).toMatchObject([{ displayName: "coach", rollCallsDone: 1 }]);
    const reassigned = await post(
      w.app,
      `/api/admin/sessions/${s}/assign`,
      { coachId: w.coach2.id, locked: false },
      w.adminCookie,
    );
    expect(reassigned.statusCode).toBe(200);
    w.addSession(-2, { coachId: w.coach2.id }); // ended, never called
    w.addSession(1, { coachId: w.coach2.id }); // upcoming: not "missing"
    expect(coaches()).toMatchObject([
      { displayName: "coach2", sessions: 3, rollCallsDone: 1, rollCallsMissing: 1 },
    ]);
  });
});

describe("csv export", () => {
  async function csvWorld() {
    const w = await world();
    w.db.update(groups).set({ name: 'Élite; "Rouges"' }).where(eq(groups.id, w.groupId)).run();
    const a = w.addSwimmer("Léa", "=EVIL()");
    const b = w.addSwimmer("Bob", "Blanc");
    const s = w.addSession(-2, { coachId: w.coach.id });
    w.mark(s, a, "present", "a;b\nc");
    w.mark(s, b, "retard");
    return { ...w, s };
  }

  it("detail: BOM, ';', JJ/MM/AAAA, quoting, formula guard, responsible coach", async () => {
    const w = await csvWorld();
    const res = await w.getAs(`/api/exports?format=csv&${w.range}&groupIds=${w.groupId}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    const raw = res.rawPayload;
    expect([...raw.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = raw.toString("utf8").slice(1);
    const date = frDate(addDays(w.today, -2));
    expect(text.split("\r\n")[0]).toBe(
      "Date;Horaire;Groupe;Entraîneur responsable;Nom;Prénom;Statut;Commentaire",
    );
    expect(text).toContain(
      `${date};10:00–11:00;"Élite; ""Rouges""";coach;'=EVIL();Léa;Présent;"a;b\nc"\r\n`,
    );
    expect(text).toContain(`${date};10:00–11:00;"Élite; ""Rouges""";coach;Blanc;Bob;Retard;\r\n`);
    const disposition = res.headers["content-disposition"] as string;
    const from = addDays(w.today, -10);
    expect(disposition).toContain(`filename="presences_Elite_`);
    expect(disposition).toContain(`filename*=UTF-8''presences_%C3%89lite%3B_Rouges_`);
    expect(disposition).toContain(`_${from}_${addDays(w.today, 10)}.csv`);
  });

  it("matrix and summary layouts; file name by scope", async () => {
    const w = await csvWorld();
    const matrix = (
      await w.getAs(`/api/exports?format=csv&layout=matrix&${w.range}`)
    ).rawPayload.toString("utf8");
    const lines = matrix.slice(1).split("\r\n");
    expect(lines[0]).toBe(
      `Groupe;Nom;Prénom;"${frDate(addDays(w.today, -2))} 10:00 Élite; ""Rouges"" C"`,
    );
    expect(lines[1]).toBe(`"Élite; ""Rouges""";'=EVIL();Léa;P`);
    expect(lines[2]).toBe(`"Élite; ""Rouges""";Blanc;Bob;R`);

    const summary = await w.getAs(
      `/api/exports?format=csv&layout=summary&${w.range}`,
      w.adminCookie,
    );
    const rows = summary.rawPayload.toString("utf8").slice(1).split("\r\n");
    expect(rows[0]).toBe(
      "Groupe;Séances;Appels faits;Marques;Présent;Absent;Excusé;Retard;Taux de présence (%)",
    );
    expect(rows[1]).toBe(`"Élite; ""Rouges""";1;1;2;1;0;0;1;100,0`);
    expect(rows[2]).toBe("Total;1;1;2;1;0;0;1;100,0");
    expect(summary.headers["content-disposition"]).toContain("presences_club_");

    const byCoach = await w.getAs(
      `/api/exports?format=csv&${w.range}&coachIds=${w.coach.id}`,
      w.adminCookie,
    );
    expect(byCoach.headers["content-disposition"]).toContain("presences_coach_");
  });
});

describe("xlsx export", () => {
  it("has the 5 sheets, a frozen matrix with responsible initials and conditional colours", async () => {
    const w = await fixed();
    const res = await w.getAs(`/api/exports?${w.range}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
    expect(res.headers["content-disposition"]).toContain(".xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as Parameters<typeof wb.xlsx.load>[0]);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Synthèse",
      "Par nageur",
      "Par entraîneur",
      "Matrice",
      "Détail",
    ]);

    const detail = wb.getWorksheet("Détail")!;
    expect(detail.getRow(1).values).toContain("Entraîneur responsable");
    expect(detail.rowCount).toBe(1 + 6);
    expect(detail.getRow(2).getCell(4).value).toBe("coach");

    const matrix = wb.getWorksheet("Matrice")!;
    expect(matrix.views[0]).toMatchObject({ state: "frozen", xSplit: 3, ySplit: 1 });
    expect(String(matrix.getRow(1).getCell(4).value).split("\n")).toEqual([
      frDate(addDays(w.today, -3)),
      "10:00 Poissons",
      "C",
    ]);
    expect(matrix.getRow(2).getCell(4).value).toBe("P"); // Alice, first session
    expect(matrix.getRow(3).getCell(4).value).toBe("A"); // Bruno
    expect(matrix.getRow(4).getCell(4).value).toBe("R"); // Clara
    // conditional formatting survives the round trip (not in exceljs' typings)
    const formattings = (matrix as unknown as { conditionalFormattings: { rules: unknown[] }[] })
      .conditionalFormattings;
    expect(formattings[0]!.rules).toHaveLength(4);

    const bySwimmer = wb.getWorksheet("Par nageur")!;
    expect(bySwimmer.getRow(4).getCell(9).value).toBe(0.5);
    expect(bySwimmer.getRow(4).getCell(9).numFmt).toBe("0.0%");
    const coachRow = wb.getWorksheet("Par entraîneur")!.getRow(2).values as unknown[];
    expect(coachRow.slice(1)).toEqual(["coach", 3, 2, 1, "Poissons"]); // 3 sessions: s1, s2 and the never-called one
    expect(wb.getWorksheet("Synthèse")!.getRow(2).getCell(9).value).toBe(0.5);
  });
});

describe("season closing", () => {
  const close = (w: Awaited<ReturnType<typeof world>>, cookie = w.adminCookie) =>
    post(w.app, `/api/admin/seasons/${w.seasonId}/close`, {}, cookie);

  it("only admins reopen with a reason, preserving archives and the next season", async () => {
    const w = await fixed();
    const first = body(await close(w));
    const url = "/api/admin/seasons/" + w.seasonId + "/reopen";
    const input = {
      activeId: first.nextSeason.id,
      closedAt: first.season.closedAt,
      reason: "Correction",
    };
    expect((await post(w.app, url, input, w.coachCookie)).statusCode).toBe(403);
    expect((await post(w.app, url, { ...input, reason: " " }, w.adminCookie)).statusCode).toBe(400);
    expect((await post(w.app, url, { ...input, activeId: null }, w.adminCookie)).statusCode).toBe(
      409,
    );
    expect(body(await post(w.app, url, input, w.adminCookie)).season).toMatchObject({
      status: "active",
      closedAt: null,
    });
    expect((await post(w.app, url, input, w.adminCookie)).statusCode).toBe(409);
    expect(
      w.db.select().from(auditLog).where(eq(auditLog.action, "season.reopen")).get()?.payloadJson,
    ).toContain("Correction");
    const second = body(await close(w));
    expect(second.nextSeason.id).toBe(first.nextSeason.id);
    expect(second.archive.folder).not.toBe(first.archive.folder);
    expect(existsSync(join(w.dir, "archives", first.archive.folder, first.archive.files[0]))).toBe(
      true,
    );
  });
  it("writes the archives, closes the season, creates and activates the next one", async () => {
    const w = await fixed();
    const res = await close(w);
    expect(res.statusCode, res.body).toBe(200);
    const out = body(res);
    expect(out.archive).toEqual({
      folder: "S",
      files: ["presences_club_S.xlsx", "presences_Poissons_S.csv"],
    });
    for (const f of out.archive.files)
      expect(existsSync(join(w.dir, "archives", "S", f))).toBe(true);

    const season = w.db.select().from(seasons).where(eq(seasons.id, w.seasonId)).get()!;
    expect(season.status).toBe("closed");
    expect(season.closedAt).not.toBeNull();
    expect(out.nextSeasonCreated).toBe(true);
    expect(out.nextSeason).toMatchObject({
      status: "active",
      startDate: addDays(season.endDate, 1),
    });
    expect(out.nextSeason.label).toBe(seasonOf(out.nextSeason.startDate).label);
    expect(
      w.db.select().from(auditLog).where(eq(auditLog.action, "season.close")).all(),
    ).toHaveLength(1);

    expect(code(await close(w))).toBe("SEASON_CLOSED");
    // the closed season is read-only
    const claim = await post(
      w.app,
      `/api/sessions/${w.addSession(1)}/claim`,
      undefined,
      w.coachCookie,
    );
    expect([claim.statusCode, code(claim)]).toEqual([409, "SEASON_CLOSED"]);
  });

  it("makes archive names downloadable even with punctuation in group and season labels", async () => {
    const w = await fixed();
    w.db.update(groups).set({ name: "Jeunes (A) & B" }).where(eq(groups.id, w.groupId)).run();
    w.db
      .update(seasons)
      .set({ label: "Saison 25 / 26 (été)" })
      .where(eq(seasons.id, w.seasonId))
      .run();
    const res = await close(w);
    expect(res.statusCode, res.body).toBe(200);
    const { folder, files } = body(res).archive;
    for (const file of files) expect(existsSync(await resolveArchive(folder, file))).toBe(true);
  });

  it("activates an existing planned next season instead of creating one; coaches cannot close", async () => {
    const w = await world();
    const season = w.db.select().from(seasons).where(eq(seasons.id, w.seasonId)).get()!;
    const nextId = uuidv7();
    w.db
      .insert(seasons)
      .values({
        id: nextId,
        label: "Suivante",
        startDate: addDays(season.endDate, 1),
        endDate: addDays(season.endDate, 300),
        status: "planned",
      })
      .run();
    expect((await close(w, w.coachCookie)).statusCode).toBe(403);
    const out = body(await close(w));
    expect(out.nextSeasonCreated).toBe(false);
    expect(out.nextSeason).toMatchObject({ id: nextId, status: "active" });
  });

  it("closes nothing when the archives cannot be written", async () => {
    const w = await world();
    const blocker = join(w.dir, "not-a-folder");
    writeFileSync(blocker, "x");
    process.env.DATA_DIR = join(blocker, "data"); // mkdir under a file fails
    const res = await close(w);
    expect(res.statusCode).toBe(500);
    expect(w.db.select().from(seasons).where(eq(seasons.id, w.seasonId)).get()!.status).toBe(
      "active",
    );
    expect(w.db.select().from(seasons).all()).toHaveLength(1);
  });

  it("only an active season can be closed", async () => {
    const w = await world();
    const planned = uuidv7();
    w.db
      .insert(seasons)
      .values({
        id: planned,
        label: "P",
        startDate: "2040-09-01",
        endDate: "2041-08-31",
        status: "planned",
      })
      .run();
    expect(
      (await post(w.app, `/api/admin/seasons/${planned}/close`, {}, w.adminCookie)).statusCode,
    ).toBe(409);
    expect(
      (await post(w.app, `/api/admin/seasons/${uuidv7()}/close`, {}, w.adminCookie)).statusCode,
    ).toBe(404);
  });
});

describe("archives", () => {
  it("lists and downloads; refuses path traversal", async () => {
    const w = await fixed();
    writeFileSync(join(w.dir, "secret.txt"), "TOPSECRET");
    expect(
      (await post(w.app, `/api/admin/seasons/${w.seasonId}/close`, {}, w.adminCookie)).statusCode,
    ).toBe(200);
    const admin = (url: string) => get(w.app, `/api/admin/archives${url}`, w.adminCookie);

    const list = body(await admin("")).archives;
    expect(list).toMatchObject([
      {
        season: "S",
        files: [{ name: "presences_club_S.xlsx" }, { name: "presences_Poissons_S.csv" }],
      },
    ]);
    expect(list[0].files[0].size).toBeGreaterThan(0);

    const xlsx = await admin("/S/presences_club_S.xlsx");
    expect(xlsx.statusCode).toBe(200);
    expect(xlsx.rawPayload.subarray(0, 2).toString()).toBe("PK"); // a zip
    expect(xlsx.headers["content-disposition"]).toContain(`filename*=UTF-8''presences_club_S.xlsx`);
    const csv = await admin("/S/presences_Poissons_S.csv");
    expect(csv.rawPayload.toString("utf8").startsWith("﻿Date;Horaire;")).toBe(true);

    // every attempt to leave archives/ is refused, none leaks the secret
    const attempts = [
      "/%2e%2e/secret.txt",
      "/S/%2e%2e%2fsecret.txt",
      "/S/..%2F..%2Fsecret.txt",
      "/S/..%5Csecret.txt",
      "/S/%2e%2e",
      "/..%2Fsecret.txt/x",
      "/S/%00.csv",
    ];
    for (const url of attempts) {
      const res = await admin(url);
      expect([400, 404], url).toContain(res.statusCode);
      expect(res.body, url).not.toContain("TOPSECRET");
    }
    // The router may normalise "%2e%2e" before us (404), so the guard is also tested directly.
    for (const [season, file] of [
      ["..", "secret.txt"],
      ["S", "../secret.txt"],
      ["S", "..\\secret.txt"],
      ["../S", "presences_club_S.xlsx"],
      ["S", ".hidden"],
      [".", "x"],
      ["S", "a/b"],
      ["S", "a\0b"],
      ["S", ""],
    ] as const) {
      await expect(resolveArchive(season, file), `${season} | ${file}`).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
    }
    await expect(resolveArchive("S", "absent.csv")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resolveArchive("S", "presences_club_S.xlsx")).resolves.toContain(
      "presences_club_S.xlsx",
    );
    expect(code(await admin("/S/absent.csv"))).toBe("NOT_FOUND");
    expect((await get(w.app, "/api/admin/archives", w.coachCookie)).statusCode).toBe(403);
    expect((await get(w.app, "/api/admin/archives/S/presences_club_S.xlsx")).statusCode).toBe(401);
  });

  it("lists nothing before any closing", async () => {
    const w = await world();
    expect(body(await get(w.app, "/api/admin/archives", w.adminCookie)).archives).toEqual([]);
  });
});

it("limits reports and attendance exports to the current team, including substitutes and empty scopes", async () => {
  const w = await fixed();
  const hidden = uuidv7();
  w.db
    .insert(groups)
    .values({ id: hidden, name: "Orques", color: "#123456", createdAt: OLD, updatedAt: OLD })
    .run();
  const swimmer = w.addSwimmer("Jean", "Dupré", hidden);
  w.mark(
    w.addSession(-1, { groupId: hidden, coachId: w.coach.id }),
    swimmer,
    "present",
    "Confidentiel",
  );
  const csv = "/api/exports?format=csv&" + w.range;
  expect((await w.getAs(csv, w.adminCookie)).body).toContain("Confidentiel");
  for (const cookie of [w.coachCookie, await login(w.app, "coach2")]) {
    for (const suffix of ["", "&groupIds=", "&coachIds=" + w.coach.id]) {
      const res = await w.getAs(csv + suffix, cookie);
      expect(res.body).toContain("Aubry");
      expect(res.body).not.toContain("Confidentiel");
    }
    expect((await w.getAs(csv + "&groupIds=" + w.groupId + "," + hidden, cookie)).statusCode).toBe(
      403,
    );
    expect(
      (await w.getAs("/api/stats/swimmers?" + w.range + "&groupId=" + hidden, cookie)).statusCode,
    ).toBe(403);
  }
  w.db.update(groups).set({ coachIds: [] }).run();
  expect((await w.getAs(csv)).body).not.toMatch(/Aubry|Dupré/);
  expect((await w.getAs("/api/stats/swimmers?" + w.range)).json().swimmers).toEqual([]);
  expect((await w.getAs("/api/stats?" + w.range)).json().buckets).toEqual([]);
});
