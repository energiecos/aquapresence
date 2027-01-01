import { expect, it } from "vitest";
import { cancelledText, closureText } from "./message";

const s = { groupName: "Débutants A", date: "2027-01-12", startTime: "18:00", endTime: "19:00" };

it("writes a message ready to send, in the order of the days", () => {
  expect(cancelledText("Club", [s])).toBe(
    "Club : la séance « Débutants A » du mardi 12 janvier, de 18:00 à 19:00, est annulée.",
  );
  expect(cancelledText("Club", [s, { ...s, date: "2027-01-01", groupName: "Ados" }])).toBe(
    "Club : séances annulées\n- Ados : vendredi 1er janvier, de 18:00 à 19:00\n- Débutants A : mardi 12 janvier, de 18:00 à 19:00",
  );
});

it("says where, when and why a place is closed", () => {
  const c = { startDate: "2027-01-11", endDate: "2027-01-15", reason: "Vidange", location: "" };
  const whole = closureText("Club", { ...c, startTime: "00:00", endTime: "24:00" });
  expect(whole).toContain("fermeture du lundi 11 janvier au vendredi 15 janvier.\n");
  expect(whole).toContain("Lieu : tous les sites.\nMotif : Vidange.");
  const part = { ...c, endDate: c.startDate, location: "Petit bassin" };
  expect(closureText("Club", { ...part, startTime: "17:00", endTime: "18:00" })).toContain(
    "fermeture le lundi 11 janvier, de 17:00 à 18:00.\nLieu : Petit bassin.",
  );
});
