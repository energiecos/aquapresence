import { describe, expect, it } from "vitest";
import { isIosDevice } from "./install";

describe("isIosDevice", () => {
  it("detects iPhone, iPad and iPadOS posing as a Mac, not a desktop Mac or Android", () => {
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isIosDevice("Mozilla/5.0 (Linux; Android 14; Pixel 7)", 5)).toBe(false);
  });
});
