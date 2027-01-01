// Coach journeys on both devices (SPEC §15). Every group named here is seeded per project in seed.ts.
import { readFile } from "node:fs/promises";
import { uuidv7 } from "../packages/shared/src/index.js";
import { expect, test } from "@playwright/test";
import { APP, apiWrite, card, choose, phone, row, sessionId, synced, take } from "./helpers";

type Session = { id: string; groupName: string; coachId: string | null; status: string };

test("manual sync recovers a hanging request without navigating", async ({ browser }) => {
  const { context, page } = await phone(browser, "camille");
  await page.goto("/profil/synchronisation");
  const panel = page.getByRole("region", { name: "Synchronisation" });
  await expect(panel.getByText("Synchronisé", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const request = window.fetch;
    window.fetch = (url, options) => {
      if (String(url).includes("/sync/bootstrap")) {
        window.fetch = request;
        return new Promise((_, reject) =>
          options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason)),
        );
      }
      return request(url, options);
    };
    window.dispatchEvent(new Event("pageshow"));
  });
  await expect(panel.getByText("Synchronisation…", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Relancer la synchronisation" }).click();
  await expect(panel.getByText("Synchronisé", { exact: true })).toBeVisible();
  await context.close();
});

test("first login: the password change is forced, then a new device is announced", async ({
  page,
  browser,
}) => {
  const username = `nouveau-${test.info().project.name}`;
  await page.goto("/historique");
  await expect(page).toHaveURL(/\/connexion/);
  await page.getByLabel("Identifiant").fill(username);
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-aquapresence");
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page).toHaveURL(/\/mot-de-passe/);
  await page.goto("/"); // cannot be skipped
  await expect(page).toHaveURL(/\/mot-de-passe/);
  await page.getByLabel("Mot de passe actuel").fill("demo-aquapresence");
  await page.getByLabel("Nouveau mot de passe (15 caractères minimum)").fill("un-nouveau-mdp-2026");
  await page.getByLabel("Confirmer le nouveau mot de passe").fill("un-nouveau-mdp-2026");
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.getByRole("heading", { name: "Aujourd’hui" })).toBeVisible();
  // No group yet: what the club says, not an empty day.
  await expect(page.getByRole("heading", { name: "Annonces en cours" })).toBeVisible();
  await expect(page.getByText("Tu n’as pas encore de groupe.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Séances de la semaine" })).toHaveCount(0);
  const me = await (await page.request.get("/api/auth/me", APP)).json();
  expect(me.user).toMatchObject({ username, mustChangePassword: false });

  const notice = page.getByRole("alert", { name: "Nouvelle connexion" });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).join())).toMatch(/signIns/);
  await expect(notice).toHaveCount(0);
  const other = await browser.newContext({
    baseURL: "http://127.0.0.1:3196",
    extraHTTPHeaders: { "X-Requested-With": "e2e" },
  });
  const login = { username, password: "un-nouveau-mdp-2026" };
  expect((await other.request.post("/api/auth/login", { data: login })).status()).toBe(200);
  await page.reload();
  await expect(notice).toContainText("Nouvel appareil connecté à ton compte");
  await notice.getByRole("button", { name: "C’était moi" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Aujourd’hui" })).toBeVisible();
  await expect(notice).toHaveCount(0);
  await other.close();
});

test("a lost phone erases its unsent entries at the next connection", async ({ browser }) => {
  const username = `perdu-${test.info().project.name}`;
  const lost = await phone(browser, "camille"); // same device profile, other account
  await lost.context.clearCookies();
  await lost.page.evaluate(() => localStorage.clear());
  await lost.page.goto("/connexion");
  await lost.page.getByLabel("Identifiant").fill(username);
  await lost.page.getByLabel("Mot de passe", { exact: true }).fill("demo-aquapresence");
  await lost.page.getByRole("button", { name: "Se connecter" }).click();
  await expect(card(lost.page, "E2E Perdu")).toBeVisible();
  await lost.context.setOffline(true);
  await take(lost.page, "E2E Perdu");
  const stored = () =>
    lost.page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open("aquapresence");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const names = ["outbox", "drafts", "swimmers", "sessions"];
            const tx = open.result.transaction(names);
            const counts = names.map((n) => tx.objectStore(n).count());
            tx.oncomplete = () => {
              open.result.close();
              resolve(counts.reduce((sum, c) => sum + c.result, 0));
            };
          };
        }),
    );
  expect(await stored()).toBeGreaterThan(0);

  // The owner reports it from another device.
  const own = await browser.newContext({
    baseURL: "http://127.0.0.1:3196",
    extraHTTPHeaders: { "X-Requested-With": "e2e" },
  });
  const login = { username, password: "demo-aquapresence" };
  expect((await own.request.post("/api/auth/login", { data: login })).ok()).toBe(true);
  const res = await own.request.post("/api/auth/sessions/revoke", { data: { lost: true } });
  expect(await res.json()).toMatchObject({ count: 1, erase: 1 });

  // Hours later: the session cookie has expired, only the device identifier is left.
  await lost.context.clearCookies({ name: "aq_session" });
  await lost.context.setOffline(false);
  await lost.page.goto("/");
  await expect(lost.page.getByText(/Appareil déclaré perdu/)).toBeVisible();
  expect(await stored()).toBe(0);
  await expect
    .poll(async () => (await (await own.request.get("/api/auth/sessions")).json()).erasures)
    .toMatchObject([{ erasedAt: expect.any(String) }]);
  await own.close();
  await lost.context.close();
});

test("take a free session and do the whole roll call online", async ({ browser }) => {
  const { context, page } = await phone(browser, "camille");
  await take(page, "E2E Online");
  const id = sessionId(page);
  await page.getByRole("button", { name: "Tous présents" }).click();
  await row(page, 2).click(); // present → absent
  await expect(page.getByRole("button", { name: "Présents 5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Terminer l’appel, 6 pointés sur 6" }).click();
  await expect(card(page, "E2E Online").getByText("6/6")).toBeVisible();
  await synced(page);

  const me = (await (await page.request.get("/api/auth/me", APP)).json()).user;
  const { mine } = (await (await page.request.get("/api/today", APP)).json()) as {
    mine: Session[];
  };
  expect(mine.find((s) => s.id === id)).toMatchObject({ coachId: me.id, status: "done" });
  const { attendance } = await (
    await page.request.get(`/api/sessions/${id}/attendance`, APP)
  ).json();
  expect(attendance.map((a: { status: string }) => a.status).sort()).toEqual([
    "absent",
    ...Array(5).fill("present"),
  ]);
  await context.close();
});

test("take over a colleague's session, after confirmation", async ({ browser }) => {
  const { context, page } = await phone(browser, "camille");
  const reprise = card(page, "E2E Reprise");
  await expect(reprise.getByText("Julien Marais")).toBeVisible();
  await reprise.getByRole("button", { name: "Reprendre" }).click();
  const dialog = page.getByRole("dialog", { name: "Reprendre la séance ?" });
  await dialog.getByRole("button", { name: "Reprendre" }).click();
  await expect(reprise.getByRole("link", { name: "Faire l'appel" })).toBeVisible();
  await synced(page);

  const { mine } = (await (await page.request.get("/api/today", APP)).json()) as {
    mine: Session[];
  };
  expect(mine.map((s) => s.groupName)).toContain(`E2E Reprise ${test.info().project.name}`);
  await context.close();
});

test("a session locked by the admin offers no claim, takeover or release to a coach", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  const locked = card(page, "E2E Verrou");
  await expect(locked.getByRole("link", { name: "Voir l'appel" })).toBeVisible();
  await expect(locked.getByRole("button", { name: /Prendre|Reprendre/ })).toHaveCount(0);
  await locked.getByRole("button", { name: /^Autres actions/ }).click();
  await expect(page.getByRole("menuitem", { name: "Voir l’appel" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /la séance$/ })).toHaveCount(0);
  await context.close();
});

test("a coach who is not responsible cannot write the roll call: UI and direct API calls", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  await card(page, "E2E Verrou").getByRole("link", { name: "Voir l'appel" }).click();
  await expect(page.getByText("Séance encadrée par Julien Marais : lecture seule.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tous présents" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Touche pour changer/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Terminer l’appel/ })).toHaveCount(0);

  const id = sessionId(page);
  const swimmerId = uuidv7(); // the right is checked before the swimmers
  const put = await apiWrite(page, "PUT", `/api/sessions/${id}/attendance`, {
    entries: [{ swimmerId, status: "present", updatedAt: new Date().toISOString() }],
  });
  expect([put.status(), (await put.json()).error.code]).toEqual([403, "NOT_SESSION_COACH"]);

  const push = await apiWrite(page, "POST", "/api/sync/push", {
    mutations: [
      {
        id: uuidv7(),
        type: "attendance.upsert",
        payload: { sessionId: id, entries: [{ swimmerId, status: "present" }] },
        clientUpdatedAt: new Date().toISOString(),
      },
    ],
  });
  const result = await push.json();
  expect(result.applied).toEqual([]);
  expect(result.rejected[0]).toMatchObject({
    code: "NOT_SESSION_COACH",
    serverState: { coachName: "Julien Marais", locked: true },
  });
  for (const action of ["claim", "takeover", "release", "cancel"]) {
    const res = await apiWrite(page, "POST", `/api/sessions/${id}/${action}`, {});
    expect(res.status(), action).toBeGreaterThanOrEqual(403);
  }
  const { attendance } = await (
    await page.request.get(`/api/sessions/${id}/attendance`, APP)
  ).json();
  expect(attendance).toEqual([]);
  await context.close();
});

test("the president reads the whole club, and only reads what is not their team's", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "president");
  const name = `E2E Verrou ${test.info().project.name}`;
  const sessions = page.getByRole("heading", { name: /^Séances du jour/ });
  await expect(sessions).toBeVisible();
  // Yesterday's forgotten calls wait: on a phone, they come before the sessions.
  const waiting = page.getByRole("region", { name: "À traiter" });
  await expect(waiting).toContainText("Appels oubliés");
  expect((await waiting.boundingBox())!.y).toBeLessThan((await sessions.boundingBox())!.y);
  await card(page, "E2E Verrou").getByRole("link", { name: "Ouvrir" }).click();
  await expect(page.getByText("Hors de ton équipe : lecture seule.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tous présents" })).toHaveCount(0);
  const put = await apiWrite(page, "PUT", `/api/sessions/${sessionId(page)}/attendance`, {
    entries: [{ swimmerId: uuidv7(), status: "present", updatedAt: new Date().toISOString() }],
  });
  expect(put.status()).toBe(403);

  await page.goto("/groupes");
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByText(/ce groupe est en lecture seule/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ajouter un nageur" })).toHaveCount(0);
  await page.getByRole("button", { name: /^E2E01/ }).click();
  await expect(page.getByRole("menuitem", { name: "Dossier individuel" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /fiche|Archiver|Supprimer/ })).toHaveCount(0);

  await page.goto("/planning");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("menuitem", { name: "Ouvrir l’appel" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Supprimer|Responsable/ })).toHaveCount(0);
  await context.close();
});

test("export the club as xlsx and as csv (Excel FR)", async ({ browser }) => {
  const { context, page } = await phone(browser, "camille");
  await page.goto("/historique");
  await page.getByRole("button", { name: "Exporter" }).click();

  const xlsx = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger" }).click();
  const x = await xlsx;
  expect(x.suggestedFilename()).toMatch(
    /^presences_club_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/,
  );
  expect((await readFile((await x.path())!)).subarray(0, 2).toString()).toBe("PK"); // zip container

  await page.getByLabel("Format").selectOption("csv");
  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger" }).click();
  const c = await csv;
  expect(c.suggestedFilename()).toMatch(/\.csv$/);
  const text = await readFile((await c.path())!, "utf8");
  expect(text.charCodeAt(0)).toBe(0xfeff); // BOM
  const [header, first] = text.slice(1).split("\r\n");
  expect(header).toContain(";");
  expect(first).toMatch(/^\d{2}\/\d{2}\/\d{4};/); // JJ/MM/AAAA
  await context.close();
});

test("coach adds, edits and deletes a personal swimmer on mobile", async ({ browser }, info) => {
  const { context, page } = await phone(browser, "camille");
  await page.goto("/groupes");
  await page.getByRole("link", { name: new RegExp("E2E Online " + info.project.name) }).click();
  await page.getByRole("button", { name: "Ajouter un nageur", exact: true }).click();
  await page.getByLabel("Prénom", { exact: true }).fill("Essai");
  await page.getByLabel("Nom", { exact: true }).fill("Temporaire");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  const target = page.getByRole("button", { name: /^Temporaire/ });
  await choose(page, target, "Modifier la fiche");
  await page.getByLabel("Prénom", { exact: true }).fill("Correction");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(target).toContainText("Correction");
  await choose(page, target, "Supprimer");
  await page.getByRole("button", { name: "Mettre à la corbeille" }).click();
  await expect(target).toHaveCount(0);
  await page.getByRole("button", { name: "Autres actions du groupe" }).click();
  await expect(page.getByRole("menuitem", { name: "Bilan du groupe" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /archivés/ })).toHaveCount(0);
  await context.close();
});

test("a swimmer on trial: added at the call, found by name, approved by the lead then the office", async ({
  browser,
}, info) => {
  const p = info.project.name;
  const { context, page } = await phone(browser, "camille");
  await take(page, "E2E Essai");
  const add = () => choose(page, "Autres actions de l’appel", "Ajouter un nageur à l’essai");
  const sheet = page.getByRole("dialog");
  const zone = page.getByRole("region", { name: "À l’essai" });
  await add();
  await sheet.getByLabel("Prénom").fill("Zoé");
  await sheet.getByLabel("Nom", { exact: true }).fill(`Nouvelle-${p}`);
  await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(zone.getByRole("listitem")).toHaveCount(1);
  // Someone of another group tries this one, and keeps their place.
  await add();
  const other = sheet.locator(`optgroup[label="E2E Online ${p}"] option`).first();
  await sheet.getByLabel("Nageur").selectOption((await other.getAttribute("value"))!);
  await expect(sheet.getByLabel("Prénom")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(zone.getByRole("listitem")).toHaveCount(2);
  await synced(page);

  await page.goto("/groupes");
  await page.getByRole("searchbox").fill(`nouvelle-${p} zo`);
  await page.getByRole("link", { name: /ZOÉ|Zoé/ }).click();
  await expect(page.getByRole("heading", { name: `E2E Essai ${p}` })).toBeVisible();
  await expect(page.getByText("À l’essai", { exact: true })).toHaveCount(1); // that card alone
  // For a coach, changing group is a trial too.
  await page.getByRole("searchbox", { name: "Rechercher un nageur" }).fill("E2E02");
  await choose(page, /^E2E02/, "Tester dans un autre groupe");
  await expect(
    sheet.getByRole("heading", { name: /^Tester .* dans un autre groupe$/ }),
  ).toBeVisible();
  await expect(sheet.getByLabel("Groupe à essayer")).toBeVisible();
  await sheet.getByRole("button", { name: "Annuler" }).click();

  const upper = p.toLocaleUpperCase("fr");
  const lead = await phone(browser, "julien");
  // The menu counts them, and « Aujourd’hui » leads there.
  await expect(
    lead.page.getByRole("status", { name: /^\d+ nageur\(s\) à l’essai à valider$/ }).last(),
  ).toBeVisible();
  await lead.page.getByRole("link", { name: /Nageurs à l’essai à valider/ }).click();
  const mine = lead.page.getByRole("region", { name: "À valider par toi" });
  await expect(
    mine.getByRole("listitem").filter({ hasText: `E2E Essai ${p} · vient de E2E Online ${p}` }),
  ).toBeVisible();
  await mine.getByRole("button", { name: `Refuser E2E01 Nageur` }).first().click();
  await lead.page.getByRole("button", { name: "Refuser l’essai", exact: true }).click();
  await expect(lead.page.getByText(/essai refusé\.$/)).toBeVisible();
  await mine.getByRole("button", { name: `Valider NOUVELLE-${upper} Zoé` }).click();
  await expect(lead.page.getByText(/ta validation est enregistrée/)).toBeVisible();
  await lead.context.close();

  const office = await phone(browser, "admin");
  await office.page.goto("/essais");
  await office.page.getByRole("button", { name: `Valider NOUVELLE-${upper} Zoé` }).click();
  await expect(office.page.getByText(`inscrit dans E2E Essai ${p}.`)).toBeVisible();
  await office.context.close();

  // The roll call follows: an ordinary member now, and the other one is back in one group only.
  await page.goto("/");
  await card(page, "E2E Essai").getByRole("link", { name: "Faire l'appel" }).click();
  await expect(
    page.getByRole("button", { name: new RegExp(`^NOUVELLE-${upper}`, "i") }),
  ).toBeVisible();
  await expect(zone).toHaveCount(0);
  await context.close();
});

test("the office removes a session from today's screen on a phone, then undoes it", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "admin");
  const mine = card(page, "E2E Retrait");
  const more = mine.getByRole("button", { name: /^Autres actions/ });
  await more.click();
  const menu = page.getByRole("menu");
  // A bottom sheet: full width, within reach of the thumb.
  const box = (await page.locator("dialog.menu").boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.width).toBe(view.width);
  expect(Math.round(box.y + box.height)).toBe(view.height);
  await menu.getByRole("menuitem", { name: "Supprimer la séance" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(mine).toHaveCount(0);
  await page.getByRole("button", { name: "Rétablir" }).click();
  await expect(mine).toBeVisible();
  await context.close();

  // A coach without the right never sees the entry.
  const coach = await phone(browser, "camille");
  await card(coach.page, "E2E Retrait")
    .getByRole("button", { name: /^Autres actions/ })
    .click();
  await expect(coach.page.getByRole("menuitem", { name: "Fiche du groupe" })).toBeVisible();
  await expect(coach.page.getByRole("menuitem", { name: /Supprimer/ })).toHaveCount(0);
  await coach.context.close();
});

test("pool-side call: repeated absences, what is left, undo and large display", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  await take(page, "E2E Bassin");
  await expect(row(page, 1)).toContainText("3 absences de suite");
  const id = sessionId(page);
  await expect(row(page, 2)).not.toContainText("absences");
  const undo = page.getByRole("button", { name: "Annuler la dernière saisie" });
  await expect(undo).toBeDisabled();

  await row(page, 1).click();
  await page.getByRole("button", { name: "À pointer 2", exact: true }).click();
  await expect(row(page, 1)).toHaveCount(0);
  await row(page, 2).click(); // stays under the finger: a second tap marks the same swimmer absent
  await row(page, 2).click();
  await expect(row(page, 2)).toContainText("Absent");
  await undo.click();
  await expect(row(page, 2)).toContainText("Présent");
  await undo.click();
  await expect(row(page, 2)).toContainText("À pointer");
  await page.getByRole("button", { name: "Tous 3", exact: true }).click();
  await expect(row(page, 1)).toBeVisible();

  await page.getByRole("button", { name: "Tous présents" }).click();
  await expect(page.getByRole("button", { name: "Présents 3", exact: true })).toBeVisible();
  await undo.click();
  await expect(page.getByRole("button", { name: "Présents 1", exact: true })).toBeVisible();
  await synced(page);
  const marks = async () =>
    (await (await page.request.get(`/api/sessions/${id}/attendance`, APP)).json()).attendance;
  await expect.poll(async () => (await marks()).length).toBe(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "Présents 1", exact: true })).toBeVisible();

  const paper = page.waitForEvent("download");
  await choose(page, "Autres actions de l’appel", "Feuille d’appel à imprimer");
  expect((await paper).suggestedFilename()).toMatch(/^appel-E2E_Bassin.*\.pdf$/);

  const html = page.locator("html");
  await page.getByRole("button", { name: "Affichage bassin" }).click();
  await expect(html).toHaveAttribute("data-pool", "");
  expect(await html.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Retour à Aujourd'hui" }).click();
  await expect(html).not.toHaveAttribute("data-pool", "");
  await context.close();
});

test("help opens the guide of the account, finds a word and is readable offline", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  await page.getByRole("link", { name: "Plus" }).click();
  await page.getByRole("link", { name: "Aide" }).click();
  await expect(page.getByLabel("Guide", { exact: true })).toHaveValue("coach");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Guide de l’entraîneur" })).toBeVisible();
  const word = page.getByRole("searchbox", { name: "Rechercher dans ce guide" });
  await word.fill("INDISPONIBILITE");
  await expect(page.getByRole("heading", { name: "Déclarer une indisponibilité" })).toBeVisible();
  await expect(page.getByText("Lire et exporter les bilans")).toHaveCount(0);
  await word.fill("zzz");
  await expect(page.getByText("Aucun chapitre ne contient ces mots.")).toBeVisible();
  await word.fill("");
  await page.getByLabel("Guide", { exact: true }).selectOption("treasurer");
  await expect(page.getByRole("heading", { name: "Guide du trésorier" })).toBeVisible();
  await context.close();
});

test("shared training library: read by all, changed by its author, copied to a call and kept offline", async ({
  browser,
}) => {
  const title = `Endurance ${test.info().project.name}`;
  const { context, page } = await phone(browser, "camille");
  await page.getByRole("link", { name: "Plus" }).click();
  await page.getByRole("link", { name: "Cahier" }).click();
  await page.getByRole("button", { name: "Nouvelle séance type" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Titre").fill(title);
  await sheet.getByLabel("Contenu").fill("400 m crawl\n8 × 50 m dos");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // A picture shows on the phone; what is not a document is refused before it leaves.
  await page.getByRole("button", { name: `Modifier ${title}` }).click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const documents = sheet.getByLabel("Ajouter des documents");
  await documents.setInputFiles({ name: "a.html", mimeType: "text/html", buffer: png });
  await expect(sheet.getByText(/a\.html n’est pas accepté/)).toBeVisible();
  await documents.setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: png });
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet).toHaveCount(0);

  const other = await phone(browser, "julien");
  await other.page.goto("/entrainements");
  await other.page.getByRole("searchbox").fill(title.toUpperCase());
  await expect(other.page.getByRole("heading", { name: title })).toBeVisible();
  await expect(other.page.getByRole("button", { name: `Modifier ${title}` })).toHaveCount(0);
  await expect(other.page.getByRole("button", { name: `Supprimer ${title}` })).toHaveCount(0);
  await other.page.getByRole("button", { name: /^plan\.png/ }).click();
  await expect(other.page.getByRole("img", { name: "plan.png" })).toHaveJSProperty(
    "naturalWidth",
    1,
  );

  await page.goto("/");
  await take(page, "E2E Cahier");
  await choose(page, "Autres actions de l’appel", "Préparer l’entraînement");
  await sheet
    .getByLabel("Séance type du cahier")
    .selectOption({ label: `${title} · Camille Roche` });
  await sheet.getByRole("button", { name: "Utiliser cette séance type" }).click();
  await expect(sheet.getByRole("textbox", { name: "Entraînement" })).toHaveValue(/8 × 50 m dos$/);
  await expect(sheet.getByRole("button", { name: "Retirer plan.png" })).toBeVisible();
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet).toHaveCount(0);
  await synced(page);
  const note = page.getByRole("button", { name: /^Entraînement : / });
  const reading = page.getByRole("dialog", { name: /^E2E Cahier/ });
  await note.click();
  await expect(reading.getByText("8 × 50 m dos")).toBeVisible();

  // Offline: still readable, document included, and changed by hand without the library.
  const picture = page.getByRole("button", { name: /^plan\.png.* · hors ligne$/ });
  await expect(picture).toBeVisible();
  await context.setOffline(true);
  await picture.click();
  await expect(page.getByRole("img", { name: "plan.png" })).toHaveJSProperty("naturalWidth", 1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("img", { name: "plan.png" })).toHaveCount(0);
  await reading.getByRole("button", { name: "Fermer la fenêtre" }).click();
  await choose(page, "Autres actions de l’appel", "Modifier l’entraînement");
  await expect(sheet.getByText(/Cahier indisponible hors ligne/)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Garder ce texte" })).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "Entraînement" }).fill("Jeux libres");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(note).toContainText("Jeux libres");
  await context.setOffline(false);
  await synced(page);

  // A text written at the pool can join the library.
  await choose(page, "Autres actions de l’appel", "Modifier l’entraînement");
  await sheet.getByRole("button", { name: "Garder ce texte dans le cahier" }).click();
  await sheet.getByLabel("Titre dans le cahier").fill(`Jeux ${title}`);
  await sheet.getByRole("button", { name: "Ajouter au cahier" }).click();
  await expect(sheet.getByText("Ajouté au cahier.")).toBeVisible();
  await sheet.getByRole("button", { name: "Annuler" }).click();

  // The library is untouched, and deleting the model leaves the session as it is.
  await page.goto("/entrainements");
  await expect(page.getByRole("heading", { name: `Jeux ${title}` })).toBeVisible();
  await expect(page.getByText(/8 × 50 m dos/).first()).toBeVisible();
  await page.getByRole("button", { name: `Supprimer ${title}`, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
  await other.context.close();
  await context.close();
});

test("absence told in advance: excused on the call, left out of « Tous présents », offline", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, "camille");
  await take(page, "E2E Annonce");
  const id = sessionId(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: /contact d’urgence pour E2E01 Nageur/ }).click();
  await page.getByRole("button", { name: "Absence annoncée à l’avance" }).click();
  const sheet = page.getByRole("dialog", { name: "Absence annoncée" });
  await sheet.getByLabel("Dernier jour").fill("2020-01-01");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await sheet.getByLabel("Dernier jour").fill(await sheet.getByLabel("Premier jour").inputValue());
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(row(page, 1)).toContainText(/Annoncé jusqu’au.*Excusé/);
  await expect(page.getByRole("button", { name: "À pointer 2", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Tous présents" }).click();
  await page.getByRole("button", { name: "Présents 2", exact: true }).click();
  // To count heads: the absent one is gone, and no tap can change a mark.
  await expect(page.getByLabel(/^E2E0\d Nageur : Présent/)).toHaveCount(2);
  await expect(page.getByText("E2E01 Nageur")).toHaveCount(0);
  await expect(row(page, 2)).toHaveCount(0);
  await page.getByRole("button", { name: "Tous 3", exact: true }).click();
  await row(page, 1).click(); // came after all
  await expect(row(page, 1)).toContainText("Présent");
  await page.getByRole("button", { name: "Annuler la dernière saisie" }).click();
  await expect(row(page, 1)).toContainText("Excusé");
  await page.getByRole("button", { name: "Terminer l’appel, 3 pointés sur 3" }).click();
  await expect(card(page, "E2E Annonce").getByText("3/3")).toBeVisible();

  await context.setOffline(false);
  await synced(page);
  const { attendance } = await (
    await page.request.get(`/api/sessions/${id}/attendance`, APP)
  ).json();
  expect(attendance.map((m: { status: string }) => m.status).sort()).toEqual([
    "excuse",
    "present",
    "present",
  ]);
  await context.close();
});

test("administrative follow-up: ticked by the office, kept from the coaches", async ({
  browser,
}, info) => {
  const office = await phone(browser, "admin");
  const page = office.page;
  await page.goto("/admin/dossiers");
  const team = page.getByLabel("Groupe", { exact: true });
  await team.selectOption(`E2E Cahier ${info.project.name}`);
  const missing = (field: string, n: number) =>
    page.getByRole("button", { name: `${field} : ${n} manquante(s), voir seulement ces nageurs` });
  const line = page.getByRole("group", { name: /^E2E01 Nageur/ });
  await missing("Licence", 3).click();
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
  await line.getByLabel("Licence").check();
  await saved;
  // The line stays under the finger until the filter changes.
  await expect(line.getByLabel("Licence")).toBeChecked();
  await expect(missing("Cotisation", 3)).toBeVisible();
  await page.getByRole("button", { name: /^Incomplets/ }).click();
  await missing("Licence", 2).click();
  await expect(line).toBeHidden();
  await page.reload();
  await team.selectOption(`E2E Cahier ${info.project.name}`);
  await expect(line.getByLabel("Licence")).toBeChecked();
  // The whole group at once, confirmed, then undone without touching the first tick.
  await page.getByRole("button", { name: "Tout cocher : Licence (2)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cocher" }).click();
  await expect(missing("Licence", 0)).toBeVisible();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(missing("Licence", 2)).toBeVisible();
  await expect(line.getByLabel("Licence")).toBeChecked();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.goto("/");
  await page.getByRole("link", { name: /Dossiers incomplets/ }).click();
  await expect(page.getByRole("button", { name: /^Incomplets/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await office.context.close();

  const coach = await phone(browser, "camille");
  expect((await coach.page.request.get("/api/admin/files", APP)).status()).toBe(403);
  await coach.page.goto("/admin/dossiers");
  await expect(coach.page).toHaveURL("http://127.0.0.1:3196/");
  await coach.context.close();
});

test("emergency contact: entered by the office, one tap to call at the pool without network", async ({
  browser,
}) => {
  const group = `E2E Urgence ${test.info().project.name}`;
  const office = await phone(browser, "admin");
  await office.page.goto("/groupes");
  await office.page.getByRole("link", { name: new RegExp(group) }).click();
  await choose(office.page, /^E2E01/, "Modifier la fiche");
  const sheet = office.page.getByRole("dialog");
  await sheet.getByLabel("Nom et lien").fill("Anne, mère");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet.getByText(/un nom et un numéro valide/)).toBeVisible();
  await sheet.getByLabel("Téléphone du contact").fill("06 00 00 00 01");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet).toBeHidden();
  await synced(office.page);
  await office.context.close();

  const holder = await phone(browser, "camille");
  const claimed = holder.page.waitForResponse((r) => r.url().includes("/api/sync/push") && r.ok());
  await take(holder.page, "E2E Urgence");
  await claimed;
  await holder.context.setOffline(true);
  await holder.page.getByRole("button", { name: /contact d’urgence pour E2E01/ }).click();
  const call = holder.page.getByRole("link", { name: /Appeler le contact d’urgence/ });
  await expect(call).toHaveAttribute("href", "tel:0600000001");
  await holder.page.getByRole("button", { name: "Annuler", exact: true }).last().click();
  await holder.page.getByRole("button", { name: /contact d’urgence pour E2E02/ }).click();
  await expect(holder.page.getByText("Aucun contact d’urgence enregistré.")).toBeVisible();
  await holder.context.close();

  // A colleague of the team who does not hold the call can still phone.
  const other = await phone(browser, "julien");
  await card(other.page, "E2E Urgence").getByRole("link", { name: group }).click();
  await other.page.getByRole("button", { name: /^Contact d’urgence de E2E01/ }).click();
  await expect(other.page.getByRole("link", { name: /Anne, mère/ })).toBeVisible();
  await expect(other.page.getByRole("radiogroup")).toHaveCount(0);
  await other.context.close();
});
