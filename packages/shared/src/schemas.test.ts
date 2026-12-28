import { describe, expect, it } from "vitest";
import { createSeasonInput } from "./schemas";

describe("createSeasonInput (ACL2-7)", () => {
  it("accepts a sporting year and refuses a season longer than 400 days", () => {
    const season = (endDate: string) =>
      createSeasonInput.safeParse({ label: "S", startDate: "2026-09-01", endDate }).success;
    expect(season("2027-08-31")).toBe(true);
    expect(season("2027-10-06")).toBe(true);
    expect(season("2027-10-07")).toBe(false);
  });
});
