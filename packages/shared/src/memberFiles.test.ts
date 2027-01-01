import { expect, it } from "vitest";
import { missingFields } from "./memberFiles.js";

it("asks an adult for everything but the parental authorization", () => {
  const m = {
    id: "1",
    name: "N",
    groupId: "1",
    emergency: true,
    groups: [],
    adult: false,
    licence: false,
    fee: true,
    consent: false,
  };
  expect(missingFields(m)).toEqual(["licence", "consent"]);
  expect(missingFields({ ...m, adult: true })).toEqual(["licence"]);
});
