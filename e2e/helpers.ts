import { devices, expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { AUTH } from "./login";

export const DEVICES = {
  "iphone-14": { ...devices["iPhone 14"], defaultBrowserType: "chromium" as const },
  "pixel-7": devices["Pixel 7"],
};
export type DeviceName = keyof typeof DEVICES;

/** Each device project has its own seeded groups (see seed.ts): « E2E Appel iphone-14 »… */
export const card = (page: Page, group: string, project = test.info().project.name) =>
  page.getByRole("group", { name: `${group} ${project}` });
export const row = (page: Page, n: number) =>
  page.getByRole("button", { name: new RegExp(`^E2E${String(n).padStart(2, "0")} Nageur`) });
export const sessionId = (page: Page) => new URL(page.url()).pathname.split("/").pop()!;
/** Online, a local write leaves on its own (no tap on the sync button). */
export const synced = (page: Page) =>
  expect(page.getByRole("button", { name: /^Synchronisé\./ })).toBeVisible({ timeout: 20_000 });

/** Takes a free session, then opens its call. */
export async function take(page: Page, group: string) {
  await card(page, group).getByRole("button", { name: "Prendre", exact: true }).click();
  await card(page, group).getByRole("link", { name: "Faire l'appel" }).click();
  await expect(page).toHaveURL(/\/appel\//);
}
/** An entry of a « … » menu: the page's own, or the one of a line. */
export async function choose(page: Page, opener: string | RegExp | Locator, item: string) {
  const button =
    typeof opener === "string" || opener instanceof RegExp
      ? page.getByRole("button", { name: opener })
      : opener;
  await button.click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** A phone of its own for an account: the project's device (or `device`), own IndexedDB. */
export async function phone(browser: Browser, who: string, device?: DeviceName) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = device
    ? DEVICES[device]
    : test.info().project.use;
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3196",
    storageState: AUTH(who),
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
  });
  const page = await context.newPage();
  await page.goto("/");
  return { context, page };
}

/** Headers of the app's own reads: the API refuses GETs without them. */
export const APP = { headers: { "X-Requested-With": "e2e" } };

/** Raw API call with the page's cookie, as a hand-made request would be (CSRF header included). */
export const apiWrite = (page: Page, method: "PUT" | "POST", url: string, data: object) =>
  page.request.fetch(url, { method, data, headers: { "X-Requested-With": "e2e" } });
