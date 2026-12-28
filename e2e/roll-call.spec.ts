import { expect, test } from "@playwright/test";
import { APP, card, phone, row, sessionId } from "./helpers";

test("roll call of 25 swimmers offline in under 30 s, then sync", async ({ browser }) => {
  const { context, page } = await phone(browser, "camille");
  await expect(card(page, "E2E Appel")).toBeVisible(); // bootstrap done: everything below reads IndexedDB
  await context.setOffline(true);

  const t0 = Date.now();
  await card(page, "E2E Appel").getByRole("button", { name: "Prendre et faire l'appel" }).click();
  await expect(page).toHaveURL(/\/appel\//);
  const id = sessionId(page);
  await page.getByRole("button", { name: "Tous présents" }).click();
  for (const n of [1, 2, 3]) await row(page, n).click(); // present → absent
  const four = row(page, 4); // long press → excused
  await four.hover();
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
  await page.getByRole("radio", { name: "Excusé" }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByLabel("21 présents sur 25")).toBeVisible();
  await page.getByRole("button", { name: "Terminer l'appel" }).click();
  expect(Date.now() - t0).toBeLessThan(30_000);

  await expect(card(page, "E2E Appel").getByText("25/25")).toBeVisible();
  await expect(page.getByText(/en attente/)).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText("Synchronisé")).toBeVisible({ timeout: 20_000 });
  const res = await page.request.get(`/api/sessions/${id}/attendance`, APP);
  const { attendance } = (await res.json()) as { attendance: { status: string }[] };
  const count = (s: string) => attendance.filter((a) => a.status === s).length;
  expect([attendance.length, count("present"), count("absent"), count("excuse")]).toEqual([
    25, 21, 3, 1,
  ]);
  await context.close();
});

test("two coaches take the same session offline: the second sees the conflict and resends", async ({
  browser,
}) => {
  const a = await phone(browser, "camille");
  const b = await phone(browser, "julien");
  for (const { page } of [a, b]) await expect(card(page, "E2E Conflit")).toBeVisible();
  await a.context.setOffline(true);
  await b.context.setOffline(true);

  for (const { page } of [a, b]) {
    await card(page, "E2E Conflit")
      .getByRole("button", { name: "Prendre et faire l'appel" })
      .click();
    await page.getByRole("button", { name: "Tous présents" }).click();
  }
  const id = sessionId(b.page);
  await row(b.page, 1).click(); // Julien marks swimmer 1 absent

  await a.context.setOffline(false); // first to reach the server keeps the session
  await expect(a.page.getByText("Synchronisé")).toBeVisible({ timeout: 20_000 });
  await b.context.setOffline(false);

  await expect(b.page.getByRole("alert")).toContainText("Séance prise en charge par Camille Roche");
  await expect(
    b.page.getByText("Séance encadrée par Camille Roche : lecture seule."),
  ).toBeVisible();
  await b.page.getByRole("button", { name: "Reprendre et renvoyer" }).click();
  await expect(b.page.getByText("Synchronisé")).toBeVisible({ timeout: 20_000 });
  await expect(b.page.getByRole("alert")).toHaveCount(0);

  const { attendance } = (await (
    await b.page.request.get(`/api/sessions/${id}/attendance`, APP)
  ).json()) as {
    attendance: { status: string }[];
  };
  expect(attendance.filter((x) => x.status === "absent")).toHaveLength(1);
  expect(attendance).toHaveLength(4);
  await a.context.close();
  await b.context.close();
});
