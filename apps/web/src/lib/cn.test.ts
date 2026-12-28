import { ATTENDANCE_STATUSES } from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("web", () => {
  it("cn() ignore les valeurs falsy", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
  });

  it("résout @aquapresence/shared", () => {
    expect(ATTENDANCE_STATUSES).toContain("retard");
  });
});
