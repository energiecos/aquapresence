import { it, expect } from "vitest";
import { uuidv7 } from "@aquapresence/shared";
import { adminWorld } from "../test-utils.js";
import {
  closures,
  sessions,
  seasons,
  seasonIntakes,
  coachHours,
  timesheets,
  processedMutations,
} from "../db/schema.js";
import { validateRestoredData } from "./restoreValidation.js";

it("accepts a full-day closure but refuses an impossible date or an inverted session time", async () => {
  const w = await adminWorld();
  try {
    const { db, today } = w;
    db.insert(closures)
      .values({
        id: uuidv7(),
        startDate: today,
        endDate: today,
        startTime: "00:00",
        endTime: "24:00",
        location: "",
        reason: "Entretien",
      })
      .run();
    w.addSession(0);
    validateRestoredData(db);
    db.update(sessions).set({ date: "2026-02-29" }).run();
    expect(() => validateRestoredData(db)).toThrow(/Créneaux et séances/);
    db.update(sessions).set({ date: today, endTime: "09:00" }).run();
    expect(() => validateRestoredData(db)).toThrow(/Créneaux et séances/);
  } finally {
    await w.app.close();
    w.db.$client.close();
  }
});
it("checks both intake formats, coach availability, monthly totals and stored synchronization results", async () => {
  const w = await adminWorld();
  try {
    const { db, coach, seasonId, admin } = w;
    const revision = uuidv7(),
      targetId = uuidv7(),
      updatedAt = new Date().toISOString();
    db.insert(seasons)
      .values({
        id: targetId,
        label: "Rentrée",
        startDate: "2028-01-01",
        endDate: "2028-12-31",
        status: "planned",
      })
      .run();
    db.insert(seasonIntakes)
      .values({
        sourceId: seasonId,
        targetId,
        revision,
        digest: "test",
        state: "applied",
        payload: JSON.stringify({ [uuidv7()]: uuidv7() }),
        author: admin.id,
        updatedAt,
      })
      .run();
    validateRestoredData(db);
    db.update(seasonIntakes).set({ state: "draft" }).run();
    expect(() => validateRestoredData(db)).toThrow(/Rentrée/);
    db.update(seasonIntakes).set({ payload: "[]" }).run();
    const hours = { seasonId, revision: null, available: null, preferred: [] };
    db.insert(coachHours)
      .values({
        coachId: coach.id,
        seasonId,
        revision,
        payload: JSON.stringify({ ...hours, seasonId: targetId }),
      })
      .run();
    expect(() => validateRestoredData(db)).toThrow(/Planning prévisionnel/);
    db.update(coachHours)
      .set({ payload: JSON.stringify(hours) })
      .run();
    const sheet = {
      coachId: coach.id,
      month: "2026-12",
      revision,
      coach: "Test",
      state: "draft",
      entries: [],
      minutes: 0,
      missingMinutes: 0,
      cents: 0,
      at: updatedAt,
      review: "",
      approvedAt: null,
      lockedAt: null,
      paidOn: null,
      reference: "",
      source: "",
    };
    db.insert(timesheets)
      .values({ coachId: coach.id, month: "2026-11", revision, payload: JSON.stringify(sheet) })
      .run();
    expect(() => validateRestoredData(db)).toThrow(/Tarifs et relevés/);
    db.update(timesheets).set({ month: sheet.month }).run();
    db.insert(processedMutations)
      .values({
        id: uuidv7(),
        userId: coach.id,
        result: "rejected",
        processedAt: updatedAt,
        rejectionJson: JSON.stringify({
          code: "VALIDATION_ERROR",
          message: "Donnée invalide",
          sessionId: null,
        }),
      })
      .run();
    validateRestoredData(db);
    db.update(processedMutations).set({ result: "applied" }).run();
    expect(() => validateRestoredData(db)).toThrow(/Synchronisation/);
  } finally {
    await w.app.close();
    w.db.$client.close();
  }
});
