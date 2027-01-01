// Runs once, after both device projects (playwright.config.ts): closing the season freezes the whole database.
import { addDays, uuidv7 } from "../packages/shared/src/index.js";
import { expect, test } from "@playwright/test";
import { APP, apiWrite, card, phone, type DeviceName } from "./helpers";

test("the admin closes the season: archives written, everything read-only on both devices", async ({
  browser,
}) => {
  const admin = await phone(browser, "admin", "iphone-14");
  const { seasons } = await (await admin.page.request.get("/api/admin/seasons", APP)).json();
  const active = (seasons as { label: string; status: string; endDate: string }[]).find(
    (s) => s.status === "active",
  )!;

  const { page } = admin;
  const planned = await apiWrite(page, "POST", "/api/admin/seasons", {
    label: "Rentrée test",
    startDate: addDays(active.endDate, 1),
    endDate: addDays(active.endDate, 365),
  });
  expect(planned.ok()).toBe(true);
  await page.goto("/admin/saisons");
  await page.getByRole("button", { name: "Préparer la rentrée" }).click();
  await page.getByText("Ajouter une nouvelle personne").click();
  await page.getByLabel("Prénom", { exact: true }).fill("Essai");
  await page.getByLabel("Nom de famille").fill("Rentrée");
  await page.getByLabel("Groupe souhaité").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Ajouter au brouillon" }).click();
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByText("Brouillon enregistré.", { exact: true })).toBeVisible();
  const coach = await phone(browser, "camille", "pixel-7");
  await coach.page.goto("/profil/rentree");
  const advice = coach.page.locator('select:has(option[value="stay"])').first();
  await advice.selectOption("stay");
  await coach.page.getByRole("button", { name: /Transmettre les modifications/ }).click();
  await expect(coach.page.getByText("Avis transmis au bureau.")).toBeVisible();
  await coach.context.close();
  await page.reload();
  await page.getByRole("button", { name: "Préparer la rentrée" }).click();
  await page.getByRole("button", { name: "Retenir cet avis" }).first().click();
  await expect(page.getByRole("button", { name: "Avis identique" }).first()).toBeDisabled();
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByText("Brouillon enregistré.", { exact: true })).toBeVisible();
  await page.getByLabel("Rechercher un nom").fill("Essai Rentrée");
  await expect(page.getByText("Essai Rentrée", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: /J’ai vérifié/ }).check();
  await page.getByRole("button", { name: "Valider la rentrée" }).click();
  await expect(page.getByText(/Rentrée validée. La bascule/)).toBeVisible();
  await page.getByRole("button", { name: "Retour aux saisons" }).click();
  await admin.page.getByRole("button", { name: "Clôturer…" }).click();
  await admin.page.getByLabel(`Tape « ${active.label} » pour confirmer`).fill(active.label);
  await admin.page.getByRole("button", { name: "Confirmer la clôture" }).click();
  await expect(admin.page.getByText(`Saison ${active.label} clôturée.`)).toBeVisible({
    timeout: 30_000,
  });
  const { archives } = await (await admin.page.request.get("/api/admin/archives", APP)).json();
  expect(archives[0].files.some((f: { name: string }) => f.name.endsWith(".xlsx"))).toBe(true);

  for (const device of ["iphone-14", "pixel-7"] as DeviceName[]) {
    const { context, page } = await phone(browser, "camille", device);
    const online = card(page, "E2E Online", device); // camille's own session (coach.spec.ts)
    await expect(online.getByRole("link", { name: "Voir l'appel" })).toBeVisible();
    await expect(online.getByRole("button", { name: /Reprendre|Prendre/ })).toHaveCount(0);
    await online.getByRole("button", { name: /^Autres actions/ }).click();
    await expect(page.getByRole("menuitem", { name: "Fiche du groupe" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /la séance$/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await online.getByRole("link", { name: "Voir l'appel" }).click();
    await expect(page.getByText("Saison clôturée : lecture seule.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Touche pour changer/ })).toHaveCount(0);

    const id = new URL(page.url()).pathname.split("/").pop()!;
    const put = await apiWrite(page, "PUT", `/api/sessions/${id}/attendance`, { entries: [] });
    expect([put.status(), (await put.json()).error.code]).toEqual([409, "SEASON_CLOSED"]);
    const push = await apiWrite(page, "POST", "/api/sync/push", {
      mutations: [
        {
          id: uuidv7(),
          type: "session.update",
          payload: { sessionId: id, notes: "après clôture" },
          clientUpdatedAt: new Date().toISOString(),
        },
      ],
    });
    expect((await push.json()).rejected[0].code).toBe("SEASON_CLOSED");
    await context.close();
  }
  await admin.page.getByRole("button", { name: "Rouvrir la saison" }).click();
  await admin.page.getByLabel("Motif de réouverture").fill("Correction de présence");
  await admin.page.getByRole("button", { name: "Confirmer la réouverture" }).click();
  await expect(admin.page.getByRole("button", { name: "Rouvrir la saison" })).toHaveCount(0);
  await expect(
    admin.page
      .getByRole("listitem")
      .filter({ hasText: active.label })
      .getByText("Active", { exact: true }),
  ).toBeVisible();
  await admin.context.close();
});
