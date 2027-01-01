import "fake-indexeddb/auto"; // must come first: Dexie reads the global at import
import {
  addDays,
  bootstrapSchema,
  isoWeekday,
  MAX_ATTENDANCE_ENTRIES,
  mutationSchema,
  toParisDate,
  uuidv7,
  type Bootstrap,
  type ErrorCode,
  type ServerState,
  type TrainingFile,
} from "@aquapresence/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAuthHandlers } from "../lib/api";
import { db, getMeta, resetLocal, setMeta } from "./dexie";
import { keepTrainingFiles, openTrainingFile } from "./files";
import {
  callView,
  claimSession,
  createSwimmer,
  ensureSessionsFromSlots,
  groupDetail,
  listConflicts,
  LocalError,
  resolveConflict,
  setAllPresent,
  todaySessions,
  toggleMark,
  undoMarks,
  updateSwimmer,
  upsertAttendance,
} from "./repository";
import {
  clearSyncedData,
  eraseAccounts,
  adoptUser,
  applyBootstrap,
  startSync,
  syncNow,
  watchDraftExpiry,
} from "./sync";

// --- a fake server: idempotent push (processed_mutations), same-batch cascade, bootstrap of a small world ---
type Verdict = null | { code: ErrorCode; message: string; serverState?: ServerState };
const iso = () => new Date().toISOString();
const today = toParisDate(iso());
const me = { id: uuidv7(), role: "coach" as const };
const bob = { id: uuidv7(), role: "coach" as const };

function world() {
  const ts = iso();
  const swimmer = (firstName: string) => ({
    id: uuidv7(),
    groupId: group.id,
    firstName,
    lastName: "X",
    birthYear: null,
    notes: null,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
    updatedBy: null,
  });
  const group = {
    id: uuidv7(),
    name: "Loutres",
    description: null,
    color: "#0a5bb5",
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  const season = {
    id: uuidv7(),
    label: "2026-2027",
    startDate: "2000-01-01",
    endDate: "2099-12-31",
    status: "active" as const,
    closedAt: null,
  };
  const session = {
    id: uuidv7(),
    groupId: group.id,
    seasonId: season.id,
    slotId: null,
    date: today,
    startTime: "18:00",
    endTime: "19:00",
    location: null,
    coachId: null as string | null,
    coachLocked: false,
    coachAssignedAt: null,
    coachAssignedBy: null,
    status: "planned" as const,
    notes: null,
    createdBy: bob.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  };
  return { group, season, session, swimmers: [swimmer("Ana"), swimmer("Léo")] };
}

const TAKEN: ServerState = { coachId: bob.id, coachName: "Bob", locked: false };
const taken = (serverState = TAKEN): Verdict => ({
  code: "SESSION_TAKEN",
  message: "Déjà prise.",
  serverState,
});

function startServer(
  w: ReturnType<typeof world>,
  decide: (m: { type: string }) => Verdict = () => null,
) {
  const processed = new Map<string, Verdict>();
  const s = {
    decide,
    processed,
    seen: [] as { id: string; type: string; payload: Record<string, unknown> }[], // really executed, replays excluded
    calls: 0,
    urls: [] as string[],
    failCall: 0, // network error on this push call number
    loseResponse: false, // the server applies the batch, the answer never arrives
    unauthenticated: false,
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      s.urls.push(url);
      if (url.startsWith("/api/sync/bootstrap")) {
        const boot: Bootstrap = {
          serverTime: iso(),
          full: !url.includes("since="),
          seasons: [w.season],
          groups: [w.group],
          slots: [],
          swimmers: w.swimmers,
          coaches: [
            { id: me.id, displayName: "Moi" },
            { id: bob.id, displayName: "Bob" },
          ],
          sessions: [w.session],
          attendance: [],
        };
        return json(200, bootstrapSchema.parse(boot));
      }
      s.calls++;
      if (s.failCall === s.calls) throw new TypeError("fetch failed");
      if (s.unauthenticated)
        return json(401, { error: { code: "UNAUTHENTICATED", message: "Connexion requise." } });
      const { mutations } = JSON.parse(String(init!.body)) as { mutations: typeof s.seen };
      const res = { applied: [] as string[], rejected: [] as unknown[] };
      const lost = new Map<string, Verdict>();
      for (const m of mutations) {
        const sid = String(m.payload.sessionId ?? m.payload.id);
        let v: Verdict;
        if (processed.has(m.id))
          v = processed.get(m.id)!; // replay: the stored answer
        else {
          v = lost.get(sid) ?? s.decide(m);
          processed.set(m.id, v);
          s.seen.push(m);
          if (v && /session\.(create|claim|takeover)/.test(m.type)) lost.set(sid, v); // cascade, same batch
        }
        if (v) res.rejected.push({ id: m.id, ...v });
        else res.applied.push(m.id);
      }
      if (s.loseResponse) {
        s.loseResponse = false;
        throw new TypeError("fetch failed");
      }
      return json(200, res);
    }),
  );
  return s;
}

let w: ReturnType<typeof world>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T10:00:00Z"));
  await resetLocal();
  await adoptUser(me.id);
  w = world();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Local copy of the world, as after a first sync. */
async function loaded(decide?: (m: { type: string }) => Verdict) {
  const server = startServer(w, decide);
  await syncNow();
  server.urls.length = 0;
  return server;
}
const outbox = () => db.outbox.orderBy("id").toArray();

describe("repository: local write → optimistic effect + outbox", () => {
  it("claims locally and queues the mutation; a refused action changes nothing", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    expect((await db.sessions.get(w.session.id))!.coachId).toBe(me.id);
    expect((await outbox()).map((r) => [r.type, r.state, r.sessionId])).toEqual([
      ["session.claim", "pending", w.session.id],
    ]);

    await expect(claimSession(me, w.session.id)).rejects.toMatchObject({
      code: "ALREADY_SESSION_COACH",
    });
    expect(await db.outbox.count()).toBe(1);
  });

  it("refuses the roll call of a colleague's session, without writing anything", async () => {
    w.session.coachId = bob.id;
    await loaded();
    const err = await upsertAttendance(me, w.session.id, [
      { swimmerId: w.swimmers[0]!.id, status: "present" },
    ]).catch((e) => e);
    expect(err).toBeInstanceOf(LocalError);
    expect(err.code).toBe("NOT_SESSION_COACH");
    expect(await db.attendance.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  it("'Tous présents' = one mutation for the active swimmers of the group", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    await setAllPresent(me, w.session.id);
    const [, all] = await outbox();
    expect(all!.type).toBe("attendance.upsert");
    expect((all!.payload as { entries: unknown[] }).entries).toHaveLength(2);
    expect(await db.attendance.count()).toBe(2);
  });

  it("'Tous présents' leaves out who told they would be away that day", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    const [first, second] = w.swimmers.map((x) => x.id) as [string, string];
    await updateSwimmer(me, first, { away: { from: w.session.date, to: w.session.date } });
    await updateSwimmer(me, second, {
      away: { from: addDays(w.session.date, 1), to: addDays(w.session.date, 9) },
    });
    await setAllPresent(me, w.session.id);
    expect((await db.attendance.toArray()).map((m) => m.swimmerId)).toEqual([second]);
    expect((await outbox()).every((r) => mutationSchema.safeParse(r).success)).toBe(true);
  });

  it("undoes an entry: former marks come back, first marks disappear, in valid mutations", async () => {
    const server = await loaded();
    await claimSession(me, w.session.id);
    const [first, second] = w.swimmers.map((x) => x.id) as [string, string];
    await upsertAttendance(me, w.session.id, [
      { swimmerId: first, status: "excuse", comment: "Rhume" },
    ]);
    const mark = await db.attendance.get([w.session.id, first]);
    await setAllPresent(me, w.session.id);
    await undoMarks(me, w.session.id, [{ swimmerId: first, mark }, { swimmerId: second }]);
    expect(await db.attendance.toArray()).toMatchObject([
      { swimmerId: first, status: "excuse", comment: "Rhume" },
    ]);
    const sent = (await outbox()).slice(-2);
    expect(sent.map((r) => r.type)).toEqual(["attendance.upsert", "attendance.clear"]);
    expect(sent.every((r) => mutationSchema.safeParse(r).success)).toBe(true);

    // Refused by the server: the sheet on this phone stays as it is until the conflict is settled.
    server.decide = (m) => (m.type === "attendance.clear" ? taken() : null);
    await syncNow();
    expect((await outbox()).map((r) => [r.type, r.state])).toEqual([
      ["attendance.clear", "conflict"],
    ]);
    expect(await db.attendance.count()).toBe(1);
  });

  it("marks absent on a second quick tap, before the screen shows the first", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    const id = w.swimmers[0]!.id;
    const tap = () => toggleMark(me, w.session.id, id);
    const [, second] = await Promise.all([tap(), tap()]);
    expect(await db.attendance.toArray()).toMatchObject([{ swimmerId: id, status: "absent" }]);
    await undoMarks(me, w.session.id, second);
    expect(await db.attendance.toArray()).toMatchObject([{ swimmerId: id, status: "present" }]);
  });

  it("shows repeated absences on the call with the club's rule, only from earlier finished calls", async () => {
    await loaded();
    const [first] = w.swimmers.map((x) => x.id) as [string];
    const past = async (days: number, status: "absent" | "present" | "excuse", done = true) => {
      const id = uuidv7();
      await db.sessions.add({
        ...w.session,
        id,
        date: addDays(today, -days),
        status: done ? "done" : "planned",
      });
      await db.attendance.add({
        sessionId: id,
        swimmerId: first,
        status,
        comment: null,
        updatedAt: iso(),
        updatedBy: me.id,
      });
    };
    await past(9, "present");
    await past(6, "absent");
    await past(4, "excuse");
    await past(2, "absent");
    await past(1, "absent", false); // unfinished: not counted
    const seen = async () => (await callView(w.session.id))!.absences.get(first);
    expect(await seen()).toBeUndefined(); // an older server sends no rule
    await setMeta({ key: "absences", value: { consecutive: 2, excuses: "ignore" } });
    expect(await seen()).toBe(2);
    await setMeta({ key: "absences", value: { consecutive: 2, excuses: "absence" } });
    expect(await seen()).toBe(3);
    await setMeta({ key: "absences", value: { consecutive: 2, excuses: "break" } });
    expect(await seen()).toBeUndefined();
  });

  it("creates a swimmer locally with a client id", async () => {
    await loaded();
    const id = await createSwimmer(me, { groupId: w.group.id, firstName: "Zoé", lastName: "Y" });
    // On trial at once: the server decides the same for a coach.
    expect(await db.swimmers.get(id)).toMatchObject({ firstName: "Zoé", trial: true });
    expect((await outbox())[0]).toMatchObject({ type: "swimmer.create", state: "pending" });
  });

  it("splits a large roll call into valid sync batches without losing any swimmers", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    await db.swimmers.bulkAdd(
      Array.from({ length: MAX_ATTENDANCE_ENTRIES }, () => ({
        ...w.swimmers[0],
        id: uuidv7(),
      })),
    );
    await setAllPresent(me, w.session.id);
    const batches = (await outbox()).filter((r) => r.type === "attendance.upsert");
    expect(batches).toHaveLength(2);
    expect(batches.every((r) => mutationSchema.safeParse(r).success)).toBe(true);
    expect(await db.attendance.count()).toBe(MAX_ATTENDANCE_ENTRIES + 2);
  });

  it("preserves the full optional date on an administrator's offline add and edit", async () => {
    await adoptUser(me.id, "admin");
    await loaded();
    const admin = { ...me, role: "admin" as const };
    const id = await createSwimmer(admin, {
      groupId: w.group.id,
      firstName: "Léa",
      lastName: "Martin",
      birthDate: "2013-04-04",
      birthYear: 2013,
    });
    expect(await db.swimmers.get(id)).toMatchObject({ birthDate: "2013-04-04" });
    expect(await db.swimmers.get(id)).not.toHaveProperty("trial"); // the office registers directly
    await updateSwimmer(admin, id, { birthDate: null, birthYear: 2013 });
    expect((await db.swimmers.get(id))?.birthDate).toBeNull();
    expect((await outbox()).map((r) => r.payload)).toMatchObject([
      { birthDate: "2013-04-04" },
      { birthDate: null, birthYear: 2013 },
    ]);
  });

  it("classifies today's sessions: mine / available / others, cancelled left out", async () => {
    await loaded();
    const mk = (coachId: string | null, status: "planned" | "cancelled" = "planned") => ({
      ...w.session,
      id: uuidv7(),
      coachId,
      status,
    });
    await db.sessions.bulkPut([mk(me.id), mk(null), mk(bob.id), mk(bob.id, "cancelled")]);
    await db.sessions.delete(w.session.id);
    const t = await todaySessions(me, today);
    expect([t.mine.length, t.available.length, t.others.length]).toEqual([1, 1, 1]);
    expect(t.available[0]!.availableActions).toContain("claim");
    expect(t.others[0]!.coachName).toBe("Bob");
  });
});

describe("sync engine", () => {
  it("recovers a suspended push on pageshow even with a stale offline flag", async () => {
    const server = await loaded();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
    vi.stubGlobal("navigator", { onLine: false });
    await claimSession(me, w.session.id);
    let suspended: AbortSignal | undefined;
    vi.mocked(fetch).mockImplementationOnce(
      (_url, init) =>
        new Promise((_, reject) => {
          suspended = init!.signal!;
          suspended.addEventListener("abort", () => reject(suspended!.reason));
        }),
    );
    const stop = startSync(me.id);
    try {
      await vi.waitFor(() => expect(suspended).toBeDefined());
      const now = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(now + 6000);
      window.dispatchEvent(new Event("pageshow"));
      clock.mockRestore();
      expect(suspended?.aborted).toBe(true);
      await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0));
      expect(server.seen.map((m) => m.type)).toEqual(["session.claim"]);
    } finally {
      stop();
      vi.restoreAllMocks();
    }
  });
  it("retire les brouillons expirés avant une reprise de session", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    await clearSyncedData();
    await db.drafts.update(me.id, { parkedAt: Date.now() - 7 * 86400000 });
    await adoptUser(me.id);
    expect(await db.drafts.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });
  it("purges expired drafts on the login screen and on resume without touching current edits", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    const day = 86400000;
    const stored = { outbox: [], sessions: [], swimmers: [], attendance: [] };
    await db.drafts.put({ ...stored, userId: bob.id, parkedAt: Date.now() - 7 * day });
    const recent = uuidv7();
    await db.drafts.put({ ...stored, userId: recent, parkedAt: Date.now() - 6 * day });
    const legacy = uuidv7();
    await db.drafts.put({ ...stored, userId: legacy });
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
    const failed = vi.fn();
    const stop = watchDraftExpiry(failed);
    try {
      await vi.waitFor(async () => expect(await db.drafts.count()).toBe(2));
      expect(await db.drafts.get(bob.id)).toBeUndefined();
      const firstSeen = (await db.drafts.get(legacy))?.parkedAt;
      expect(firstSeen).toBeGreaterThan(0);
      await db.drafts.update(recent, { parkedAt: Date.now() - 8 * day });
      window.dispatchEvent(new Event("pageshow"));
      await vi.waitFor(async () => expect(await db.drafts.count()).toBe(1));
      expect((await db.drafts.get(legacy))?.parkedAt).toBe(firstSeen);
      expect(await db.outbox.count()).toBe(1);
      expect(failed).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
  it("parks edits on logout, never sends them as another coach and restores them on return", async () => {
    const server = await loaded();
    await claimSession(me, w.session.id);
    await clearSyncedData();
    expect(await db.swimmers.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    await adoptUser(bob.id);
    await syncNow();
    expect(server.seen).toHaveLength(0);
    await expect(claimSession(me, w.session.id)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await adoptUser(me.id);
    expect(await db.outbox.count()).toBe(1);
    expect(await db.drafts.count()).toBe(0);
    await syncNow();
    expect(server.seen[0]?.type).toBe("session.claim");
  });
  it("erases a lost account with its unsent entries, never those of another account", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    const stored = { outbox: [], sessions: [], swimmers: [], attendance: [], parkedAt: Date.now() };
    await db.drafts.put({ ...stored, userId: bob.id });
    await eraseAccounts([bob.id]);
    expect(await db.drafts.count()).toBe(0);
    expect(await db.outbox.count()).toBe(1); // the current account keeps working
    await db.drafts.put({ ...stored, userId: bob.id });
    await eraseAccounts([me.id]);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.swimmers.count()).toBe(0);
    expect(await db.drafts.count()).toBe(1);
    await db.drafts.put({ ...stored, userId: me.id }); // parked by the expired session
    await eraseAccounts([me.id]);
    expect((await db.drafts.toArray()).map((d) => d.userId)).toEqual([bob.id]);
  });
  it("online, a local write is pushed on its own, without waiting for the 30 s timer", async () => {
    const server = await loaded();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
    const stop = startSync(me.id);
    try {
      await vi.waitFor(() => expect(server.urls.length).toBeGreaterThan(0)); // startup sync…
      await syncNow(); // …joined until it is over
      server.urls.length = 0;
      await claimSession(me, w.session.id);
      await vi.waitFor(() => expect(server.seen.map((m) => m.type)).toEqual(["session.claim"]), {
        timeout: 2_000,
      });
      await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0));
    } finally {
      stop();
    }
  });

  it("pushes in batches of 50; a failure mid-way keeps the rest, then everything goes through", async () => {
    const server = await loaded();
    await db.outbox.bulkAdd(
      Array.from({ length: 120 }, () => ({
        id: uuidv7(),
        type: "swimmer.update" as const,
        payload: { swimmerId: w.swimmers[0]!.id, notes: "x" },
        clientUpdatedAt: iso(),
        attempts: 0,
        state: "pending" as const,
      })),
    );
    server.failCall = 2;
    await syncNow();
    expect(await db.outbox.count()).toBe(70); // first batch of 50 is gone
    expect((await outbox()).map((r) => r.attempts)).toEqual([
      ...Array(50).fill(1),
      ...Array(20).fill(0),
    ]); // only the failed batch counts

    await syncNow();
    expect(await db.outbox.count()).toBe(0);
    expect(server.seen).toHaveLength(120);
  });

  it("replays idempotently: a lost answer resends the same ids, the server runs each once", async () => {
    const server = await loaded();
    await claimSession(me, w.session.id);
    const [{ id }] = await outbox();
    server.loseResponse = true;
    await syncNow();
    expect((await outbox()).map((r) => r.id)).toEqual([id]); // still queued, same id
    await syncNow();
    expect(await db.outbox.count()).toBe(0);
    expect(server.calls).toBe(2);
    expect(server.seen).toHaveLength(1);
  });

  it("a 401 keeps the queue, asks for the login, and resumes after it", async () => {
    const server = await loaded();
    const onUnauthenticated = vi.fn();
    setAuthHandlers({ onUnauthenticated, onPasswordChangeRequired() {} });
    await claimSession(me, w.session.id);
    server.unauthenticated = true;
    await syncNow();
    expect(onUnauthenticated).toHaveBeenCalled();
    expect(await db.outbox.count()).toBe(1);
    expect((await outbox())[0]!.state).toBe("pending");

    server.unauthenticated = false; // logged in again
    await syncNow();
    expect(await db.outbox.count()).toBe(0);
  });

  it("a refused claim becomes a conflict: real coach shown, roll call kept, later batches not sent", async () => {
    const server = await loaded((m) => (m.type === "session.claim" ? taken() : null));
    await claimSession(me, w.session.id);
    for (let i = 0; i < 55; i++) {
      await upsertAttendance(me, w.session.id, [
        { swimmerId: w.swimmers[i % 2]!.id, status: i % 2 ? "absent" : "present" },
      ]);
    }
    w.session.coachId = bob.id; // Bob got there first while I was offline
    await syncNow();

    expect(server.seen).toHaveLength(50); // the 6 queued behind were cascaded locally, not sent
    const rows = await outbox();
    expect(rows).toHaveLength(56);
    expect(rows.every((r) => r.state === "conflict" && r.code === "SESSION_TAKEN")).toBe(true);
    expect(rows.every((r) => r.serverState?.coachName === "Bob")).toBe(true);

    const s = (await db.sessions.get(w.session.id))!;
    expect(s.coachId).toBe(bob.id); // optimistic assignment undone
    expect(await db.attendance.count()).toBe(2); // the roll call I entered is still there
    // …and a pull must not wipe it
    await applyBootstrap({ ...emptyBoot(), sessions: [w.session] });
    expect(await db.attendance.count()).toBe(2);
  });
});

const emptyBoot = (): Bootstrap => ({
  serverTime: iso(),
  full: false,
  seasons: [],
  groups: [],
  slots: [],
  swimmers: [],
  coaches: [],
  sessions: [],
  attendance: [],
});

describe("pull", () => {
  it("applies a change of coach, then asks only for the delta", async () => {
    const server = await loaded();
    expect((await db.sessions.get(w.session.id))!.coachId).toBeNull();
    w.session.coachId = bob.id; // the admin imposed Bob meanwhile
    w.session.coachLocked = true;
    await syncNow();
    expect(await db.sessions.get(w.session.id)).toMatchObject({
      coachId: bob.id,
      coachLocked: true,
    });
    expect(server.urls[0]).toMatch(/since=/);
    expect(await getMeta("since")).toBeTruthy();
  });

  it("reads everything again once after an update that added synced fields", async () => {
    const server = await loaded();
    await setMeta({ key: "fields", value: 1 });
    await syncNow();
    expect(server.urls.at(-1)).not.toMatch(/since=/);
    await syncNow();
    expect(server.urls.at(-1)).toMatch(/since=/);
  });

  it("never overwrites a session that still has an unsent mutation", async () => {
    await loaded();
    await claimSession(me, w.session.id);
    await applyBootstrap({ ...emptyBoot(), sessions: [{ ...w.session, coachId: null }] });
    expect((await db.sessions.get(w.session.id))!.coachId).toBe(me.id);
  });
});

describe("documents of the coming sessions", () => {
  const file = (name: string): TrainingFile => ({ id: uuidv7(), name, size: 4 });
  const [soon, later, old] = [file("a.pdf"), file("b.pdf"), file("c.pdf")];
  const keep = (owner = me.id) => keepTrainingFiles(owner, new AbortController().signal);
  const kept = async () => (await db.files.toCollection().primaryKeys()).sort();
  const fetched = vi.fn();

  beforeEach(async () => {
    fetched.mockReset().mockImplementation(async () => new Response("%PDF"));
    vi.stubGlobal("fetch", fetched);
    const session = (days: number, trainingFiles?: TrainingFile[]) => ({
      ...w.session,
      id: uuidv7(),
      date: addDays(today, days),
      trainingFiles,
    });
    await db.sessions.bulkPut([
      session(0, [soon!]),
      session(7, [soon!]),
      session(8, [later!]),
      session(-1, [old!]),
      session(1),
    ]);
  });

  it("are read without network, and leave with their session", async () => {
    await db.files.put({ id: old!.id, data: new ArrayBuffer(1) });
    await keep();
    expect(await kept()).toEqual([soon!.id]);
    await keep();
    expect(fetched).toHaveBeenCalledTimes(1); // once is enough

    fetched.mockRejectedValue(new TypeError("fetch failed"));
    const { blob, name } = await openTrainingFile(soon!);
    expect([name, blob.type, blob.size]).toEqual(["a.pdf", "application/pdf", 4]);
    await expect(openTrainingFile(later!)).rejects.toMatchObject({ code: "NETWORK" });

    await clearSyncedData(); // signed out: nothing stays
    expect(await kept()).toEqual([]);
  });

  it("are not stored for another account, nor for every group of an administrator", async () => {
    await keep(bob.id); // the account changed during the download
    expect(await kept()).toEqual([]);
    await setMeta({ key: "role", value: "admin" });
    await keep();
    expect(await kept()).toEqual([]);
    await db.sessions.toCollection().modify({ coachId: me.id });
    await keep();
    expect(await kept()).toEqual([soon!.id]);
  });
});

describe("resolveConflict", () => {
  async function conflict(serverState = TAKEN) {
    const server = await loaded((m) => (m.type === "session.claim" ? taken(serverState) : null));
    await claimSession(me, w.session.id);
    await upsertAttendance(me, w.session.id, [{ swimmerId: w.swimmers[0]!.id, status: "present" }]);
    await upsertAttendance(me, w.session.id, [
      { swimmerId: w.swimmers[0]!.id, status: "retard" },
      { swimmerId: w.swimmers[1]!.id, status: "absent" },
    ]);
    w.session.coachId = bob.id; // Bob got there first while I was offline
    w.session.coachLocked = serverState.locked;
    await syncNow();
    return server;
  }

  it("discard: forgets the roll call and the next pull is a full one", async () => {
    const server = await conflict();
    expect(await db.outbox.where("state").equals("conflict").count()).toBe(3);
    await resolveConflict(me, w.session.id, "discard");
    expect(await db.outbox.count()).toBe(0);
    expect(await db.attendance.count()).toBe(0);
    server.urls.length = 0;
    await syncNow();
    expect(server.urls[0]).not.toMatch(/since=/);
  });

  it("takeover-and-resend: a fresh takeover, then ONE roll call with my final marks", async () => {
    const server = await conflict();
    const oldIds = (await outbox()).map((r) => r.id);
    expect((await listConflicts(me))[0]!.canResend).toBe(true);

    await resolveConflict(me, w.session.id, "takeover-and-resend");
    const queued = await outbox();
    expect(queued.map((r) => [r.type, r.state])).toEqual([
      ["session.takeover", "pending"],
      ["attendance.upsert", "pending"],
    ]);
    expect(queued.some((r) => oldIds.includes(r.id))).toBe(false); // new ids: the old ones are replayed as rejected
    expect((await db.sessions.get(w.session.id))!.coachId).toBe(me.id);
    const { entries } = queued[1]!.payload as { entries: { swimmerId: string; status: string }[] };
    expect(entries.map((e) => e.status).sort()).toEqual(["absent", "retard"]); // last mark per swimmer

    server.decide = () => null;
    await syncNow();
    expect(await db.outbox.count()).toBe(0);
    expect(server.seen.slice(-2).map((m) => m.type)).toEqual([
      "session.takeover",
      "attendance.upsert",
    ]);
  });

  it("takeover-and-resend is refused when the admin locked the session", async () => {
    await conflict({ coachId: bob.id, coachName: "Bob", locked: true });
    expect((await listConflicts(me))[0]!.canResend).toBe(false);
    await expect(resolveConflict(me, w.session.id, "takeover-and-resend")).rejects.toMatchObject({
      code: "SESSION_LOCKED",
    });
    expect(await db.outbox.where("state").equals("conflict").count()).toBe(3); // nothing lost
  });
});

describe("ensureSessionsFromSlots: today's slot sessions created offline", () => {
  const slot = (over: Partial<typeof w.session> & Record<string, unknown> = {}) => ({
    id: uuidv7(),
    groupId: w.group.id,
    weekday: isoWeekday(today),
    startTime: "18:00",
    endTime: "19:00",
    location: "Bassin 1",
    defaultCoachId: null as string | null,
    coachLocked: false,
    active: true,
    updatedAt: iso(),
    ...over,
  });
  const load = async (slots: ReturnType<typeof slot>[]) => {
    await db.groups.put(w.group);
    await db.seasons.put(w.season);
    await db.coaches.put({ id: bob.id, displayName: "Bob" });
    await db.slots.bulkPut(slots);
  };

  it.each([true, false])(
    "drops deleted groups and related records on sync (full=%s)",
    async (full) => {
      await load([slot()]);
      await db.sessions.put(w.session);
      await db.swimmers.bulkPut(w.swimmers);
      await db.attendance.put({
        sessionId: w.session.id,
        swimmerId: w.swimmers[0]!.id,
        status: "present",
        comment: null,
        updatedAt: iso(),
        updatedBy: me.id,
      });
      expect(await db.groups.get(w.group.id)).toBeDefined();
      await applyBootstrap({ ...emptyBoot(), full, groupIds: full ? undefined : [] });
      expect(await db.sessions.count()).toBe(0);
      expect(await db.attendance.count()).toBe(0);
      expect(await db.swimmers.count()).toBe(0);
      expect(await db.groups.get(w.group.id)).toBeUndefined();
      expect(await db.slots.count()).toBe(0);
    },
  );
  it("a free slot: free locally, create then release queued; a second call creates nothing", async () => {
    await load([slot()]);
    await ensureSessionsFromSlots(me, today);
    await ensureSessionsFromSlots(me, today);
    const [s] = await db.sessions.toArray();
    expect(s).toMatchObject({ coachId: null, coachLocked: false, location: "Bassin 1" });
    expect((await outbox()).map((r) => r.type)).toEqual(["session.create", "session.release"]);
  });

  it("a slot with a default coach or a lock keeps them, without release", async () => {
    await load([slot({ defaultCoachId: bob.id, coachLocked: true })]);
    await ensureSessionsFromSlots(me, today);
    expect(await db.sessions.toArray()).toMatchObject([{ coachId: bob.id, coachLocked: true }]);
    expect((await outbox()).map((r) => r.type)).toEqual(["session.create"]);
  });

  it("skips another weekday, an inactive slot and a session already there", async () => {
    const taken = slot();
    await load([slot({ weekday: (isoWeekday(today) % 7) + 1 }), slot({ active: false }), taken]);
    await db.sessions.add({ ...w.session, slotId: taken.id });
    await ensureSessionsFromSlots(me, today);
    expect(await db.sessions.count()).toBe(1);
    expect(await db.outbox.count()).toBe(0);
  });

  it.each([true, false])(
    "a session removed by the office stays removed offline (full=%s)",
    async (full) => {
      const taken = slot();
      await load([taken]);
      const row = { ...w.session, slotId: taken.id };
      await db.sessions.put(row);
      const boot = { ...emptyBoot(), full, groups: [w.group], seasons: [w.season], slots: [taken] };
      await applyBootstrap({ ...boot, sessions: [{ ...row, deletedAt: iso() }] });
      await ensureSessionsFromSlots(me, today);
      expect(await db.outbox.count()).toBe(0);
      expect(await todaySessions(me, today)).toEqual({ mine: [], available: [], others: [] });
      expect(await callView(row.id)).toBeNull();
      await applyBootstrap({ ...boot, full: false, sessions: [row] }); // put back
      expect((await todaySessions(me, today)).available).toHaveLength(1);
    },
  );
});

describe("callView", () => {
  it("lists active swimmers by last name with their marks; null for an unknown session", async () => {
    await loaded();
    await db.swimmers.update(w.swimmers[1]!.id, { archived: true });
    const v = await callView(w.session.id);
    expect(v!.swimmers.map((x) => x.firstName)).toEqual(["Ana"]);
    expect(v!.groupName).toBe("Loutres");
    expect(await callView(uuidv7())).toBeNull();
  });
});

describe("groups screen", () => {
  it("groupDetail: swimmers (archived included), upcoming sessions with actions; move and archive are queued", async () => {
    await loaded();
    await updateSwimmer(me, w.swimmers[0]!.id, { archived: true });
    await updateSwimmer(me, w.swimmers[1]!.id, { groupId: uuidv7() });
    expect((await db.swimmers.get(w.swimmers[0]!.id))!.archived).toBe(true);
    expect((await db.outbox.toArray()).filter((r) => r.type === "swimmer.update")).toHaveLength(2);

    const d = await groupDetail(me, w.group.id, today);
    expect(d!.swimmers.map((x) => x.id)).toEqual([w.swimmers[0]!.id]);
    expect(d!.upcoming.map((x) => x.id)).toEqual([w.session.id]);
    expect(d!.upcoming[0]!.availableActions).toContain("claim");
    expect(await groupDetail(me, uuidv7(), today)).toBeNull();
  });
});
