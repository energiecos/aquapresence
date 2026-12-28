import { describe, expect, it } from "vitest";
import { busyLanes, laneLabel, lanePlan, laneUse, sharedLanes, type LanePlan } from "./lanes.js";
import { uuidv7 } from "./uuid.js";
import type { Venue } from "./venues.js";

const [group, slot, session, siteId, poolId] = Array.from({ length: 5 }, uuidv7) as [
  string,
  string,
  string,
  string,
  string,
];
const place = (o: Partial<Venue>): Venue => ({
  id: uuidv7(),
  name: "",
  kind: "pool",
  parent: siteId,
  capacity: null,
  aliases: [],
  open: [],
  ...o,
});
const venues = [
  place({ id: siteId, name: "Complexe", kind: "site", parent: null }),
  place({ id: poolId, name: "Grand bassin", aliases: ["Piscine municipale"] }),
  place({ name: "Couloir 2", kind: "lane", parent: poolId }),
  place({ name: "Musculation", kind: "room" }),
];
const plan: LanePlan = {
  enabled: true,
  pools: [{ name: "Grand bassin", count: 6 }],
  groups: { [group]: [2, 1] },
  slots: { [slot]: [3] },
  sessions: { [session]: { date: "2027-01-12", lanes: [] } },
};
const at = (o: object = {}) =>
  laneUse(plan, venues, { groupId: group, date: "2027-01-12", ...o }, "2027-01-12");

describe("lanes", () => {
  it("takes the most precise choice, an empty one included", () => {
    expect(at()?.lanes).toEqual([1, 2]);
    expect(at({ slotId: slot })?.lanes).toEqual([3]);
    expect(at({ slotId: slot, id: session })).toMatchObject({ lanes: [], special: true });
    expect(at({ groupId: uuidv7() })?.lanes).toEqual([]);
  });
  it("shows nothing when switched off, for a past day or at a place without lanes", () => {
    expect(laneUse({ ...plan, enabled: false }, venues, { groupId: group })).toBeNull();
    expect(laneUse(undefined, venues, { groupId: group })).toBeNull();
    expect(at({ date: "2027-01-11" })).toBeNull();
    expect(at({ location: "Musculation" })).toBeNull();
    expect(at({ location: "Ailleurs" })).toBeNull();
  });
  it("finds the pool by its name, an old name or one of its lanes", () => {
    for (const location of [null, "", " grand BASSIN ", "Piscine municipale", "Couloir 2"])
      expect(at({ location })?.pool, String(location)).toBe("Grand bassin");
    // A pool named after the whole site must not give lanes to its gym.
    const site = { ...plan, pools: [{ name: "Complexe", count: 4 }] };
    expect(laneUse(site, venues, { groupId: group, location: "Musculation" })).toBeNull();
    expect(laneUse(site, venues, { groupId: group, location: "Complexe" })?.count).toBe(4);
    // With two pools, a session without a place could be in either.
    const two = { ...plan, pools: [...plan.pools, { name: "Petit bassin", count: 2 }] };
    expect(laneUse(two, venues, { groupId: group })).toBeNull();
  });
  it("hides the lanes a smaller pool does not have", () => {
    const small = { ...plan, pools: [{ name: "Grand bassin", count: 1 }] };
    expect(laneUse(small, venues, { groupId: group })?.lanes).toEqual([1]);
  });
  it("names lanes in French", () => {
    expect([[], [3], [2, 1], [3, 1, 2], [1, 2, 5]].map((l) => laneLabel(l))).toEqual([
      "",
      "Ligne 3",
      "Lignes 1 et 2",
      "Lignes 1 à 3",
      "Lignes 1, 2 et 5",
    ]);
  });
  it("sees a shared lane only in the same pool, on the same day, at the same time", () => {
    const block = (id: string, startTime: string, endTime: string, lanes: number[], o = {}) => ({
      id,
      day: 1,
      startTime,
      endTime,
      name: id,
      use: { pool: "A", count: 6, lanes, special: false },
      ...o,
    });
    const own = block("Poissons", "18:00", "19:00", [1, 2]);
    const others = [
      own,
      block("Dauphins", "18:30", "20:00", [2, 3]),
      block("Avant", "17:00", "18:00", [1]),
      block("Autre jour", "18:00", "19:00", [1], { day: 2 }),
      block("Autre bassin", "18:00", "19:00", [1], {
        use: { pool: "B", count: 6, lanes: [1], special: false },
      }),
    ];
    expect([...busyLanes(others, own)]).toEqual([
      [2, ["Dauphins"]],
      [3, ["Dauphins"]],
    ]);
    expect(sharedLanes(others, own)).toEqual([2]);
  });
  it("refuses a lane listed twice, out of range, and two pools with one name", () => {
    const bad = (o: object) => lanePlan.safeParse({ ...plan, ...o }).success;
    expect(bad({})).toBe(true);
    expect(bad({ groups: { [group]: [1, 1] } })).toBe(false);
    expect(bad({ groups: { [group]: [21] } })).toBe(false);
    expect(bad({ pools: [...plan.pools, { name: "GRAND BASSIN", count: 2 }] })).toBe(false);
  });
});
