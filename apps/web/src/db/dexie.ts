// Local-first store (SPEC §8): screens read these tables, writes go through repository.ts → outbox.
import type { LanePlan, Venue } from "@aquapresence/shared";
import {
  type Attendance,
  type Bootstrap,
  type Closure,
  type ErrorCode,
  type Group,
  type MutationType,
  type Season,
  type ServerState,
  type Session,
  type Slot,
  type Swimmer,
} from "@aquapresence/shared";
import Dexie, { type Table } from "dexie";

type Coach = { active?: boolean; id: string; displayName: string };

/**
 * `pending` = waiting for the server; `conflict` = rejected, kept for the user to resolve (never dropped
 * silently). Ordered by `id` (UUID v7, monotonic): the push order is the creation order.
 */
export interface OutboxRow {
  id: string;
  type: MutationType;
  payload: unknown;
  clientUpdatedAt: string;
  attempts: number;
  state: "pending" | "conflict";
  sessionId?: string; // session the mutation is about (none for swimmers)
  lastError?: string; // rejection message, or last network/server error while pending
  code?: ErrorCode; // rejection code
  serverState?: ServerState;
}

// since: serverTime of the last pull · needFull: next pull must be full · userId: owner of the local
// data and outbox · persistAsked: navigator.storage.persist() already requested.
type MetaValues = {
  absences: Bootstrap["absences"];
  venues: Venue[];
  lanes: LanePlan | undefined; // undefined: option off
  closures: Closure[];
  since: string;
  needFull: boolean;
  fields: number;
  userId: string;
  role: string;
  scopedGroups: boolean;
  persistAsked: boolean;
};
type Meta = { [K in keyof MetaValues]: { key: K; value: MetaValues[K] } }[keyof MetaValues];

class AquaDb extends Dexie {
  groups!: Table<Group, string>;
  slots!: Table<Slot, string>;
  swimmers!: Table<Swimmer, string>;
  coaches!: Table<Coach, string>;
  seasons!: Table<Season, string>;
  sessions!: Table<Session, string>;
  attendance!: Table<Attendance, [string, string]>;
  outbox!: Table<OutboxRow, string>;
  meta!: Table<Meta, string>;
  files!: Table<{ id: string; data: ArrayBuffer }, string>; // bytes: old iOS loses stored blobs
  drafts!: Table<
    {
      parkedAt?: number;
      userId: string;
      outbox: OutboxRow[];
      sessions: Session[];
      swimmers: Swimmer[];
      attendance: Attendance[];
    },
    string
  >;

  constructor() {
    super("aquapresence");
    this.version(1).stores({
      groups: "id",
      slots: "id, groupId",
      swimmers: "id, groupId",
      coaches: "id",
      seasons: "id",
      sessions: "id, date, coachId, groupId",
      attendance: "[sessionId+swimmerId], sessionId",
      outbox: "id, sessionId, state",
      meta: "key",
    });
    this.version(2).stores({ drafts: "userId" });
    this.version(3).stores({ files: "id" });
  }
}

export const db = new AquaDb();

/**
 * Raise it with every field added to a synced row. An older app dropped what it did not know, and an
 * incremental pull never sends an unchanged row again: the first pull after the update is a full one.
 */
export const SYNC_FIELDS = 6;

export async function getMeta<K extends keyof MetaValues>(
  key: K,
): Promise<MetaValues[K] | undefined> {
  return (await db.meta.get(key))?.value as MetaValues[K] | undefined;
}
export const setMeta = (m: Meta) => db.meta.put(m);

/** Full reset, including parked drafts (test fixtures only). */
export const resetLocal = () =>
  db.transaction("rw", db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
