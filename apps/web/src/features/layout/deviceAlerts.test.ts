import { expect, it } from "vitest";
import { quiet, defaults, enabledAlerts, type Preferences } from "./alertPrefs";
it("applies Paris quiet hours across midnight and supports daytime or disabled silence", () => {
  expect(quiet(defaults, "21:00")).toBe(true);
  expect(quiet(defaults, "06:59")).toBe(true);
  expect(quiet(defaults, "07:00")).toBe(false);
  expect(quiet({ ...defaults, from: "12:00", to: "15:00" }, "13:00")).toBe(true);
  expect(quiet({ ...defaults, from: "12:00", to: "12:00" }, "12:00")).toBe(false);
});
it("keeps backup alerts private to administrators and opts out by default", () => {
  const data = { vacancy: "d", backup: "a", message: "b", missed: "c" };
  const p: Preferences = { ...defaults, active: ["backup", "vacancy", "message"] };
  expect(enabledAlerts(defaults, data, true)).toEqual([]);
  expect(enabledAlerts(p, data, true)).toEqual(["backup", "vacancy", "message"]);
  expect(enabledAlerts(p, data, false)).toEqual(["message"]);
});
