import { expect, it } from "vitest";
import { idSchema } from "./schemas.js";
import { uuidv7 } from "./uuid.js";

it("produces valid, unique, time-ordered UUID v7", () => {
  const a = uuidv7(1_700_000_000_000);
  const b = uuidv7(1_700_000_000_001);
  expect(idSchema.safeParse(a).success).toBe(true);
  expect(a[14]).toBe("7");
  expect(a < b).toBe(true);
  expect(a.slice(0, 13)).toBe("018bcfe5-6800"); // 1_700_000_000_000 ms = 0x018bcfe56800
});

it("stays strictly increasing within one millisecond", () => {
  const ids = Array.from({ length: 5000 }, () => uuidv7(1_800_000_000_000));
  expect(ids.every((id, i) => i === 0 || ids[i - 1]! < id)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
});
