import { test, expect } from "@playwright/test";
import { APP, card, phone, sessionId, take } from "./helpers";

test("offline idle expiration hides the call and reconnecting its owner restores and sends the draft", async ({
  page,
  context,
}) => {
  await page.clock.install();
  const login = async () => {
    await page.getByLabel("Identifiant").fill("camille");
    await page.getByLabel("Mot de passe", { exact: true }).fill("demo-aquapresence");
    await page.locator("form button[type=submit]").click();
  };
  await page.goto("/connexion");
  await login();
  const group = card(page, "E2E Brouillon");
  await expect(group).toBeVisible();
  await context.setOffline(true);
  await take(page, "E2E Brouillon");
  const id = sessionId(page);
  await page.getByRole("button", { name: "Tous présents" }).click();
  await expect(page.getByRole("button", { name: "Présents 3", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Terminer l’appel/ }).click();
  await expect(group.getByText("3/3")).toBeVisible();
  await page.clock.fastForward(30 * 60000 + 5000);
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  await expect(group).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  await page.clock.setSystemTime(new Date());
  await context.setOffline(false);
  await login();
  await expect(group).toBeVisible();
  await expect
    .poll(
      async () => {
        const response = await page.request.get("/api/sessions/" + id + "/attendance", APP);
        return response.ok() ? (await response.json()).attendance.length : 0;
      },
      { timeout: 15000 },
    )
    .toBe(3);
});

test("mobile coach downloads a sports report and uses the profile without horizontal overflow", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  try {
    await page.goto("/historique/saison");
    await expect(page.getByText(/Mes groupes actuels · Calcul/)).toBeVisible();
    await expect(page.getByText("Budget et archives du club")).toHaveCount(0);
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "Télécharger le bilan PDF" }).click();
    expect((await file).suggestedFilename()).toMatch(/\.pdf$/);
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.goto("/plus");
    await page.getByRole("link", { name: /Mon profil/ }).click();
    await page.getByRole("link", { name: "Alertes" }).click();
    await page.getByRole("checkbox", { name: "Messages non lus" }).check();
    await expect(page.getByRole("checkbox", { name: "Sauvegarde à contrôler" })).toHaveCount(0);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.getByRole("link", { name: "Retour au profil" }).click();
    await page.getByRole("link", { name: "Mon agenda personnel" }).click();
    await expect(page.getByRole("button", { name: "Créer le lien privé" })).toBeDisabled();
    expect(await overflow()).toBeLessThanOrEqual(1);
  } finally {
    await context.close();
  }
});
