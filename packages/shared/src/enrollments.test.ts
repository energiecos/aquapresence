import { expect, it } from "vitest";
import { daysLabel, expectedOn } from "./enrollments.js";
import { uuidv7 } from "./uuid.js";

it("expects a swimmer on the chosen weekdays of the registration only", () => {
  const seasonId = uuidv7();
  const period = { seasonId, startDate: "2027-01-01", endDate: "2027-01-31" };
  const fridays = { period: { ...period, days: [5] } };
  expect(expectedOn(fridays, "2027-01-08", seasonId)).toBe(true);
  expect(expectedOn(fridays, "2027-01-07", seasonId)).toBe(false); // Thursday
  expect(expectedOn(fridays, "2027-02-05", seasonId)).toBe(false); // a Friday, too late
  expect(expectedOn({ period }, "2027-01-07", seasonId)).toBe(true);
  expect(expectedOn({}, "2027-01-07", seasonId)).toBe(true);
  expect(daysLabel([4, 2])).toBe("le mardi et le jeudi");
  expect(daysLabel(null)).toBe("");
});
