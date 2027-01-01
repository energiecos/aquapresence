import { uuidv7 } from "@aquapresence/shared";
import ExcelJS from "exceljs";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { adminMfa, calendarFeeds, trash } from "../db/schema.js";
import { adminWorld, get } from "../test-utils.js";
import { rotate } from "./backup.js";
import { renderXlsx } from "./exports.js";
import { consumeOtp, findMfa, mfaKeyState, protectFactors, sealMfa, totp } from "./mfa.js";
import { purgeExpiredTrash } from "./trash.js";

it("migration MFA, reprise avec la même clé et refus si clé absente", async () => {
  const w = await adminWorld(),
    dir = mkdtempSync(join(tmpdir(), "aq-test-factor-"));
  try {
    const key = join(dir, "test.key");
    writeFileSync(key, randomBytes(32).toString("hex"));
    vi.stubEnv("MFA_KEY_FILE", key);
    const secret = randomBytes(20);
    w.db
      .insert(adminMfa)
      .values({
        userId: w.admin.id,
        secret: secret.toString("base64"),
        recoveryHashes: [],
        lastStep: 0,
      })
      .run();
    protectFactors(w.db);
    const factor = findMfa(w.db, w.admin.id)!;
    expect(factor.secret.startsWith("v1:")).toBe(true);
    expect(factor.secret).not.toContain(secret.toString("base64"));
    protectFactors(w.db);
    expect(findMfa(w.db, w.admin.id)).toEqual(factor);
    const otp = totp(secret, Math.floor(Date.now() / 30000));
    vi.stubEnv("MFA_KEY_FILE", key + "-missing");
    expect(() => consumeOtp(w.db, factor, otp)).toThrow();
    vi.stubEnv("MFA_KEY_FILE", key);
    consumeOtp(w.db, factor, otp);
    expect(findMfa(w.db, w.admin.id)!.lastStep).toBeGreaterThan(0);
    // Fresh installation whose key file was not mounted: known at startup, before any enrolment.
    w.db.delete(adminMfa).run();
    vi.stubEnv("MFA_KEY_FILE", dir);
    protectFactors(w.db);
    expect(mfaKeyState()).toBe("error");
    expect(() => sealMfa(w.admin.id, secret)).toThrow(/Clé MFA à rétablir/);
    vi.stubEnv("MFA_KEY_FILE", key);
    protectFactors(w.db);
    expect(mfaKeyState()).toBe("external");
  } finally {
    vi.unstubAllEnvs();
    await w.app.close();
    w.db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("corbeille, purge automatique par défaut, seules les entrées échues sont retirées", async () => {
  const w = await adminWorld();
  try {
    for (const day of ["2026-01-01", "2026-03-01"])
      w.db
        .insert(trash)
        .values({
          id: uuidv7(),
          kind: "swimmer",
          targetId: uuidv7(),
          summary: "",
          label: "test",
          author: "test",
          contents: "{}",
          createdAt: "2025-12-01",
          purgeAfter: day + "T00:00:00.000Z",
        })
        .run();
    const now = new Date("2026-02-01");
    vi.stubEnv("AUTO_PURGE_TRASH", "false");
    expect(purgeExpiredTrash(w.db, now)).toBe(0);
    vi.stubEnv("AUTO_PURGE_TRASH", undefined);
    expect((await get(w.app, "/api/admin/trash", w.adminCookie)).json().automatic).toBe(true);
    expect(purgeExpiredTrash(w.db, now)).toBe(1);
    expect(purgeExpiredTrash(w.db, now)).toBe(0);
    expect(w.db.select().from(trash).all()).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
    await w.app.close();
    w.db.$client.close();
  }
});
it("journal des versions réservé, calendrier expiré, cohérence des écritures admin", async () => {
  const w = await adminWorld();
  try {
    expect((await get(w.app, "/api/admin/versions", w.coachCookie)).statusCode).toBe(403);
    expect((await get(w.app, "/api/admin/versions", w.adminCookie)).json().changes).toContain(
      "## 2.40.0",
    );
    w.db
      .insert(calendarFeeds)
      .values({ userId: w.coach.id, hash: "test", created: new Date(0).toISOString() })
      .run();
    expect((await get(w.app, "/api/calendar", w.coachCookie)).json().created).toBeNull();
    expect(
      (
        await w.app.inject({
          url: "/api/admin/groups",
          method: "POST",
          headers: {
            cookie: w.adminCookie,
            "x-sync-owner": w.coach.id,
            "x-requested-with": "test",
          },
          payload: {},
        })
      ).statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
    w.db.$client.close();
  }
});
it("XLSX conserve un libellé de type formule en texte sans formule exécutable", async () => {
  const bytes = await renderXlsx([{ name: "Test", header: ["Nom"], rows: [["=1+1"]] }]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as Parameters<typeof book.xlsx.load>[0]);
  const cell = book.worksheets[0]!.getCell("A2");
  expect(cell.type).toBe(ExcelJS.ValueType.String);
  expect(cell.formula).toBeUndefined();
});

it("rotation des copies manuelles uniquement sur option, sans toucher aux autres fichiers", async () => {
  const folder = mkdtempSync(join(tmpdir(), "aq-test-rotation-"));
  try {
    const copy = join(folder, "manuel_2026-01-01T10-00-00.000Z.db");
    const other = join(folder, "manuel_sauvegarde.db");
    for (const f of [copy, other]) {
      writeFileSync(f, "fixture");
      utimesSync(f, new Date("2026-01-01"), new Date("2026-01-01"));
    }
    const now = new Date("2026-06-01");
    vi.stubEnv("MANUAL_KEEP_DAYS", "");
    await rotate(folder, "2026-05-01", now);
    expect(existsSync(copy)).toBe(true);
    vi.stubEnv("MANUAL_KEEP_DAYS", "90");
    await rotate(folder, "2026-05-01", now);
    expect(existsSync(copy)).toBe(false);
    expect(existsSync(other)).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  }
});
