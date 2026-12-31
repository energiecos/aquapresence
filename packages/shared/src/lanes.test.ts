import { describe, expect, it } from "vitest";
import {
  addLane,
  busyLanes,
  freedLanes,
  laneLabel,
  laneParts,
  lanePlan,
  laneText,
  laneUse,
  sharedLanes,
  type LanePlan,
} from "./lanes.js";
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
      use: {
        pool: "A",
        count: 6,
        lanes,
        steps: [] as { at: number; lanes: number[] }[],
        special: false,
      },
      ...o,
    });
    const own = block("Poissons", "18:00", "19:00", [1, 2]);
    const others = [
      own,
      block("Dauphins", "18:30", "20:00", [2, 3]),
      block("Avant", "17:00", "18:00", [1]),
      block("Autre jour", "18:00", "19:00", [1], { day: 2 }),
      block("Autre bassin", "18:00", "19:00", [1], {
        use: { pool: "B", count: 6, lanes: [1], steps: [], special: false },
      }),
    ];
    expect([...busyLanes(others, own)]).toEqual([
      [2, ["Dauphins"]],
      [3, ["Dauphins"]],
    ]);
    expect(sharedLanes(others, own)).toEqual([2]);

    // Lane 2 is given back at 18:30, when the other group arrives: nobody shares any more.
    const early = { ...own, use: { ...own.use, steps: [{ at: 30, lanes: [1] }] } };
    expect(sharedLanes(others, early)).toEqual([]);
    const late = { ...own, use: { ...own.use, steps: [{ at: 45, lanes: [1] }] } };
    expect(sharedLanes(others, late)).toEqual([2]);
    // Seen from the other group, the same answer.
    expect(sharedLanes([early, others[1]!], others[1]!)).toEqual([]);
    expect(sharedLanes([late, others[1]!], others[1]!)).toEqual([2]);
  });
  it("offers the lanes given back during a session, and adds one until the end", () => {
    const use = (lanes: number[], steps: { at: number; lanes: number[] }[] = []) => ({
      pool: "A",
      count: 4,
      lanes,
      steps,
      special: false,
    });
    const block = (id: string, startTime: string, endTime: string, u: ReturnType<typeof use>) => ({
      id,
      day: 1,
      startTime,
      endTime,
      name: id,
      use: u,
    });
    const own = block("Débutants", "18:00", "19:00", use([1]));
    const others = [
      own,
      block("Ados", "17:00", "18:30", use([2])), // gone at 18:30
      block("Masters", "18:00", "20:00", use([3, 4], [{ at: 40 + 5, lanes: [3] }])), // 4 at 18:45
      block("Soir", "18:45", "20:00", use([4])), // and takes 4 back
    ];
    expect(freedLanes(others, own)).toEqual([{ lane: 2, at: 30 }]);
    expect(freedLanes(others.slice(0, 3), own)).toEqual([
      { lane: 2, at: 30 },
      { lane: 4, at: 45 },
    ]);
    // Rounded up to a quarter of an hour counted from the start of this session.
    expect(freedLanes(others, { ...own, startTime: "18:10" })).toEqual([{ lane: 2, at: 30 }]);
    const more = addLane({ lanes: [1], steps: [] }, 2, 30);
    expect(laneText({ ...own.use, ...more }, own)).toBe("Ligne 1, puis à 18:30 lignes 1 et 2");
    expect(freedLanes(others, { ...own, use: { ...own.use, ...more } })).toEqual([]);
    // Later changes keep the lane too, and the one at the same time is completed.
    const steps = [
      { at: 45, lanes: [1, 3] },
      { at: 30, lanes: [] },
      { at: 15, lanes: [4] },
    ];
    expect(addLane({ lanes: [1], steps }, 2, 30).steps).toEqual([
      { at: 15, lanes: [4] },
      { at: 30, lanes: [2] },
      { at: 45, lanes: [1, 2, 3] },
    ]);
  });
  it("changes lanes during a session, from any quarter of an hour on", () => {
    const steps = [
      { at: 45, lanes: [] },
      { at: 15, lanes: [2, 1] },
    ];
    const day = { ...plan, slotSteps: { [slot]: steps } };
    const hours = { startTime: "18:00", endTime: "19:00" };
    const event = { groupId: group, slotId: slot };
    const use = laneUse(day, venues, event);
    expect(laneText(use, hours)).toBe(
      "Ligne 3, puis à 18:15 lignes 1 et 2, puis à 18:45 aucune ligne",
    );
    expect(laneParts({ ...hours, use }).map((p) => [p.startTime, p.endTime])).toEqual([
      ["18:00", "18:15"],
      ["18:15", "18:45"],
      ["18:45", "19:00"],
    ]);
    // The changes follow a slot moved to another time, and those after its end are ignored.
    expect(laneText(use, { startTime: "18:10", endTime: "18:55" })).toBe(
      "Ligne 3, puis à 18:25 lignes 1 et 2",
    );
    // A change to the same lanes, whatever their order, is not a change.
    const same = { ...use!, lanes: [1, 2], steps: [{ at: 15, lanes: [2, 1] }, steps[0]!] };
    expect(laneText(same, hours)).toBe("Lignes 1 et 2, puis à 18:45 aucune ligne");
    // One session changed on its own does not inherit the changes of its usual day.
    expect(laneUse(day, venues, { ...event, id: session })?.steps).toEqual([]);
    // Without lanes chosen for that day, the changes left over do not apply.
    expect(laneUse({ ...day, slots: {} }, venues, event)?.steps).toEqual([]);
    expect(laneText(laneUse(plan, venues, event), hours)).toBe("Ligne 3");
    expect(laneText(null, hours)).toBe("");
    const valid = (s: object[]) =>
      lanePlan.safeParse({ ...plan, slotSteps: { [slot]: s } }).success;
    expect(valid(steps)).toBe(true);
    expect(valid([{ at: 20, lanes: [1] }])).toBe(false);
    expect(valid([{ at: 0, lanes: [1] }])).toBe(false);
    expect(valid([steps[0]!, steps[0]!])).toBe(false);
  });
  it("refuses a lane listed twice, out of range, and two pools with one name", () => {
    const bad = (o: object) => lanePlan.safeParse({ ...plan, ...o }).success;
    expect(bad({})).toBe(true);
    expect(bad({ groups: { [group]: [1, 1] } })).toBe(false);
    expect(bad({ groups: { [group]: [21] } })).toBe(false);
    expect(bad({ pools: [...plan.pools, { name: "GRAND BASSIN", count: 2 }] })).toBe(false);
  });
});
