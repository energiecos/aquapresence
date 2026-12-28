import { describe, expect, it } from "vitest";
import {
  availableActions,
  canCancel,
  canClaim,
  canRelease,
  canTakeOver,
  canWriteAttendance,
  type AssignmentInput,
  type AssignmentSession,
  type AssignmentUser,
  type Check,
} from "./assignment.js";
import type { ErrorCode } from "./constants.js";

const USERS = {
  admin: { id: "a", role: "admin" },
  owner: { id: "c1", role: "coach" }, // the session's coach
  other: { id: "c2", role: "coach" },
} satisfies Record<string, AssignmentUser>;
const WHO = ["admin", "owner", "other"] as const;

const STATES = {
  free: { coachId: null, coachLocked: false },
  freeLocked: { coachId: null, coachLocked: true }, // should not exist, but must stay safe
  taken: { coachId: "c1", coachLocked: false },
  locked: { coachId: "c1", coachLocked: true },
} as const;
type State = keyof typeof STATES;

const session = (state: State, over: Partial<AssignmentSession> = {}): AssignmentSession => ({
  ...STATES[state],
  status: "planned",
  seasonStatus: "active",
  ...over,
});

type Expected = "ok" | ErrorCode;
// Expected result per state, in the order [admin, owner, other], season active, session planned.
const TABLE: Record<
  string,
  { fn: (i: AssignmentInput) => Check; rows: Record<State, Expected[]> }
> = {
  canClaim: {
    fn: canClaim,
    rows: {
      free: ["ok", "ok", "ok"],
      freeLocked: ["ok", "SESSION_LOCKED", "SESSION_LOCKED"],
      taken: ["SESSION_TAKEN", "ALREADY_SESSION_COACH", "SESSION_TAKEN"],
      locked: ["SESSION_TAKEN", "ALREADY_SESSION_COACH", "SESSION_TAKEN"],
    },
  },
  canTakeOver: {
    fn: canTakeOver,
    rows: {
      free: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      freeLocked: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      taken: ["ok", "ALREADY_SESSION_COACH", "ok"],
      locked: ["ok", "ALREADY_SESSION_COACH", "SESSION_LOCKED"],
    },
  },
  canRelease: {
    fn: canRelease,
    rows: {
      free: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      freeLocked: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      taken: ["NOT_SESSION_COACH", "ok", "NOT_SESSION_COACH"],
      locked: ["NOT_SESSION_COACH", "SESSION_LOCKED", "NOT_SESSION_COACH"],
    },
  },
  canWriteAttendance: {
    fn: canWriteAttendance,
    rows: {
      free: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      freeLocked: ["SESSION_UNASSIGNED", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      taken: ["ok", "ok", "NOT_SESSION_COACH"],
      locked: ["ok", "ok", "NOT_SESSION_COACH"],
    },
  },
  canCancel: {
    fn: canCancel,
    rows: {
      free: ["ok", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      freeLocked: ["ok", "SESSION_UNASSIGNED", "SESSION_UNASSIGNED"],
      taken: ["ok", "ok", "NOT_SESSION_COACH"],
      locked: ["ok", "SESSION_LOCKED", "NOT_SESSION_COACH"],
    },
  },
};

const toCheck = (e: Expected): Check => (e === "ok" ? { ok: true } : { ok: false, code: e });

describe.each(Object.entries(TABLE))("%s", (_name, { fn, rows }) => {
  describe.each(Object.keys(STATES) as State[])("session %s", (state) => {
    it.each(WHO.map((w, i) => [w, rows[state][i]!] as const))("%s → %s", (who, expected) => {
      expect(fn({ user: USERS[who], session: session(state) })).toEqual(toCheck(expected));
    });
    it.each(WHO)("closed season freezes it for %s", (who) => {
      expect(fn({ user: USERS[who], session: session(state, { seasonStatus: "closed" }) })).toEqual(
        {
          ok: false,
          code: "SEASON_CLOSED",
        },
      );
    });
    it.each(WHO)("cancelled session freezes it for %s", (who) => {
      expect(fn({ user: USERS[who], session: session(state, { status: "cancelled" }) })).toEqual({
        ok: false,
        code: "SESSION_CANCELLED",
      });
    });
  });
});

describe("edge cases", () => {
  it("a closed season wins over a cancelled session", () => {
    const s = session("taken", { seasonStatus: "closed", status: "cancelled" });
    expect(canWriteAttendance({ user: USERS.owner, session: s })).toEqual({
      ok: false,
      code: "SEASON_CLOSED",
    });
  });
  it("a finished ('done') session can still be corrected by its coach", () => {
    expect(
      canWriteAttendance({ user: USERS.owner, session: session("taken", { status: "done" }) }),
    ).toEqual({ ok: true });
  });
  it("the admin lock does not bind the admin, even as the session's coach", () => {
    const s = { ...session("locked"), coachId: "a" };
    expect(canRelease({ user: USERS.admin, session: s })).toEqual({ ok: true });
  });
});

describe("availableActions", () => {
  const actions = (who: keyof typeof USERS, state: State, over: Partial<AssignmentSession> = {}) =>
    availableActions({ user: USERS[who], session: session(state, over) });

  it("free session: any coach can claim, nothing else", () => {
    expect(actions("other", "free")).toEqual(["claim"]);
  });
  it("my session: release, take the roll, cancel", () => {
    expect(actions("owner", "taken")).toEqual(["release", "writeAttendance", "cancel"]);
  });
  it("my locked session: only the roll", () => {
    expect(actions("owner", "locked")).toEqual(["writeAttendance"]);
  });
  it("a colleague's session: take over (read-only otherwise); nothing when locked", () => {
    expect(actions("other", "taken")).toEqual(["takeover"]);
    expect(actions("other", "locked")).toEqual([]);
  });
  it("admin: claim a free session, take over / write / cancel a locked one", () => {
    expect(actions("admin", "free")).toEqual(["claim", "cancel"]);
    expect(actions("admin", "locked")).toEqual(["takeover", "writeAttendance", "cancel"]);
  });
  it("closed season: no action for anyone", () => {
    for (const w of WHO) expect(actions(w, "taken", { seasonStatus: "closed" })).toEqual([]);
  });
});

it("applique les limites à la minute de fin et au septième jour inclus", () => {
  const now = { date: "2026-03-08", time: "18:00" };
  const input = {
    now,
    user: USERS.owner,
    session: session("taken", { date: now.date, endTime: "18:00" }),
  };
  expect(availableActions(input)).toEqual(["writeAttendance"]);
  expect(availableActions({ ...input, user: USERS.other })).toEqual([]);
  expect(availableActions({ ...input, session: { ...input.session, date: "2026-03-01" } })).toEqual(
    ["writeAttendance"],
  );
  expect(availableActions({ ...input, session: { ...input.session, date: "2026-02-28" } })).toEqual(
    [],
  );
  expect(
    availableActions({ ...input, session: { ...input.session, endTime: "18:01", markedCount: 1 } }),
  ).toEqual(["release", "writeAttendance"]);
});
