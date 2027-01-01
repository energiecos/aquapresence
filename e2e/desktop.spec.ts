import { createHmac } from "node:crypto";
import { addDays, toParisDate, parisToUtcIso, uuidv7 } from "../packages/shared/src/index";
import { test, expect, type Page } from "@playwright/test";
import { card, choose, synced } from "./helpers";
import { AUTH } from "./login";

test.use({ storageState: AUTH("admin"), colorScheme: "light" });

const groupList = (page: Page) => page.getByRole("list", { name: "Groupes", exact: true });
const tools = "Autres actions sur les groupes";
test("club identity, installed icons, mobile login and reset", async ({ page, browser }) => {
  await page.goto("/admin/club");
  await page.getByLabel("Nom de l’application").fill("Club des Dauphins");
  await page.getByLabel("Message d’accueil").fill("Bienvenue au bassin");
  for (const name of ["Logo et icône", "Favicon personnalisé", "Photo d’accueil"]) {
    await page.getByLabel(name).setInputFiles("apps/web/public/icons/icon-512.png");
    await expect(page.getByRole("button", { name: "Enregistrer", exact: true })).toBeEnabled();
  }
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Identité enregistrée.")).toBeVisible();
  await expect(page).toHaveTitle("Club des Dauphins");
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest.name).toBe("Club des Dauphins");
  for (const icon of manifest.icons) {
    expect(icon.src).toContain("/club/icon-");
    expect((await page.request.get(icon.src)).headers()["content-type"]).toContain("image/png");
  }
  const login = await browser.newPage({
    viewport: { width: 360, height: 720 },
    storageState: { cookies: [], origins: [] },
  });
  await login.goto(new URL("/connexion", page.url()).href);
  await expect(login.getByText("Bienvenue au bassin")).toBeVisible();
  await expect(login.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    /icon-180.png\?v=[0-9a-f-]+$/,
  );
  expect(await login.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await login.close();
  await page.getByRole("button", { name: "Valeurs par défaut" }).click();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveTitle("AquaPresence");
});
test("one menu on a computer and on a phone, neighbours as tabs, saved theme", async ({ page }) => {
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Navigation principale" });
  await page.getByRole("link", { name: "Profil" }).click();
  await page.getByRole("button", { name: "Sombre", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await rail.getByRole("link", { name: "Planning", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  // The settings are one entry; its pages are tabs.
  const backups = page.getByRole("link", { name: "Sauvegardes", exact: true });
  await expect(backups).toHaveCount(0);
  await rail.getByRole("link", { name: "Réglages" }).click();
  await backups.click();
  await expect(page).toHaveURL(/\/admin\/sauvegardes$/);
  // The addresses of the previous menu still lead somewhere.
  await page.goto("/admin/planning?semaine=2026-01-05");
  await expect(page).toHaveURL(/\/planning\?semaine=2026-01-05$/);
  await page.setViewportSize({ width: 360, height: 750 });
  await expect(page.getByRole("table")).toBeHidden();
  await expect(rail).toBeHidden();
  const tabs = page.getByRole("navigation", { name: "Onglets" });
  await expect(tabs.getByRole("link")).toHaveCount(5);
  await tabs.getByRole("link", { name: "Plus" }).click();
  await page.getByRole("link", { name: "Réglages" }).click();
  await page.getByRole("link", { name: "Comptes et droits" }).click();
  await expect(page.getByRole("button", { name: "Nouveau compte" })).toBeVisible();
  await tabs.getByRole("link", { name: "Plus" }).click();
  await page.getByRole("link", { name: /Mon profil/ }).click();
  await page.getByRole("button", { name: "Système", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("create an individual coaching account and show the password once", async ({ page }) => {
  await page.goto("/admin/entraineurs");
  await page.getByRole("button", { name: "Nouveau compte" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Identifiant").fill("tess-club");
  await dialog.getByLabel("Nom affiché").fill("Tess Lebrun");
  await dialog.getByLabel("Rôle").selectOption("coach");
  await dialog.getByRole("button", { name: "Créer le compte" }).click();
  await expect(dialog).toHaveAccessibleName("Mot de passe provisoire");
  await dialog.getByRole("button", { name: /noté le mot de passe/ }).click();
  await expect(page.getByRole("button", { name: "Gérer le compte de Tess Lebrun" })).toBeVisible();
  await expect(page.getByText("Copier le mot de passe")).toHaveCount(0);
});

test("delete an empty group after confirmation", async ({ page }) => {
  await page.goto("/groupes");
  await choose(page, "Ajouter", "Un groupe");
  await page.getByLabel("Nom", { exact: true }).fill("Groupe erreur");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  const row = groupList(page).getByRole("link", { name: /^Groupe erreur/ });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Supprimer le groupe" }).click();
  await page.getByRole("button", { name: "Mettre à la corbeille" }).click();
  await expect(row).toHaveCount(0);
  await choose(page, tools, "Corbeille");
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Filtrer la corbeille").fill("Groupe erreur");
  await expect(panel.getByRole("button", { name: "Purger" })).toBeDisabled();
  await panel.getByRole("button", { name: "Restaurer" }).click();
  await panel.getByRole("button", { name: "Confirmer la restauration" }).click();
  await expect(panel.getByText("Restauration terminée.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row).toHaveCount(1);
});
test("CSV preview, fallback group, date, one duplicate, and synced roster", async ({ page }) => {
  await page.goto("/groupes");
  await choose(page, "Ajouter", "Importer un fichier CSV");
  await page.getByLabel("Fichier CSV").setInputFiles({
    name: "membres.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "\uFEFFNom;Prénom;Date de naissance;Groupe\r\nRivière;Gaëlle;07/02/2015;Débutants A\r\nPetitjean;Aïda;;\r\nPetitjean;Aïda;;\r\nRoux;Émile;;Seniors loisirs",
    ),
  });
  await page.getByLabel("Groupe par défaut").selectOption({ label: "Débutants A" });
  await page.getByRole("button", { name: "Vérifier le fichier" }).click();
  await expect(page.getByText("Groupes à créer (1)")).toBeVisible();
  await expect(page.getByText(/Gaëlle/).first()).toBeVisible();
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByText(/Import terminé. 3 membres ajoutés. 1 groupe créé/)).toBeVisible();
  // A second file only brings who to call, for a card that has nobody.
  await page.getByRole("button", { name: "Importer un autre fichier" }).click();
  await page.getByLabel("Fichier CSV").setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Nom;Prénom;Groupe;Contact d’urgence;Téléphone du contact\nPetitjean;Aïda;Débutants A;Anne, mère;612345678",
    ),
  });
  await page.getByRole("button", { name: "Vérifier le fichier" }).click();
  await expect(page.getByText("1 contact à compléter")).toBeVisible();
  await expect(page.getByText("Anne, mère · 0612345678")).toBeVisible();
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByText(/1 contact d’urgence ajouté à des fiches existantes/)).toBeVisible();
  await page.goto("/admin/dossiers");
  await page.getByRole("button", { name: /^Sans contact d’urgence/ }).click();
  await page.getByLabel("Rechercher un nageur").fill("petitjean");
  await expect(page.getByText("Aucun nageur sans contact.")).toBeVisible();
  await page.getByLabel("Rechercher un nageur").fill("riviere");
  await page.getByRole("link", { name: /Rivière Gaëlle/ }).click();
  await expect(page.getByLabel("Rechercher un nageur")).toHaveValue("Gaëlle Rivière");
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("link", { name: "Groupes", exact: true })
    .click();
  // Found in another group than the open one: theirs opens, on them alone.
  const swimmer = page.getByRole("button", { name: /^Rivière Gaëlle/ });
  await page.getByLabel("Rechercher un groupe ou un nageur").fill("gaelle");
  await page.getByRole("link", { name: /^Rivière Gaëlle/ }).click();
  await expect(page.getByLabel("Rechercher un nageur")).toHaveValue("Gaëlle Rivière");
  await expect(swimmer).toContainText("07/02/2015");
  await choose(page, swimmer, "Supprimer");
  await page.getByRole("button", { name: "Annuler" }).click();
  await choose(page, swimmer, "Supprimer");
  await page.getByRole("button", { name: "Mettre à la corbeille" }).click();
  await expect(page.getByText("Aucun nageur.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Petitjean Aïda/ })).toBeVisible();
  await expect(swimmer).toHaveCount(0);
  const group = groupList(page).getByRole("link", { name: /^Seniors loisirs/ });
  await group.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Supprimer le groupe" }).click();
  const force = page.getByRole("button", { name: "Mettre à la corbeille" });
  await expect(force).toBeDisabled();
  await page.getByLabel("Recopie « Seniors loisirs » pour confirmer").fill("Seniors loisirs");
  await force.click();
  await expect(group).toHaveCount(0);
  await page.reload();
  await expect(groupList(page).getByRole("link", { name: /^Débutants A/ })).toBeVisible();
  await expect(group).toHaveCount(0);
});

test("built PWA starts without network after first sync", async ({ page, context }) => {
  // Nothing of the application itself may trip the Content-Security-Policy.
  const refused: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("CSP refused")) refused.push(m.text());
  });
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.log("CSP refused", e.violatedDirective, e.blockedURI),
    ),
  );
  await page.goto("/");
  await expect(page.getByRole("group", { name: "E2E Appel iphone-14" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByText("Hors ligne")).toBeVisible();
  await expect(page.getByRole("group", { name: "E2E Appel iphone-14" })).toBeVisible();
  expect(refused).toEqual([]);
});

test("club tools: roster, payroll, exceptional closure and login announcement", async ({
  page,
}) => {
  const headers = { "X-Requested-With": "test" };
  const day = addDays(toParisDate(new Date().toISOString()), 7); // next week: other tests count this one
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  await page.goto("/groupes");
  await choose(page, tools, "Exporter les nageurs");
  await button("Préparer le CSV").click();
  await expect(dialog.getByRole("button", { name: /Télécharger/ }).first()).toBeVisible();
  await page.goto("/admin/tresorerie");
  await expect(page.getByRole("heading", { name: "Heures et taux par entraîneur" })).toBeVisible();
  await page.goto(`/planning?semaine=${day}`);
  const { sessions } = await (
    await page.request.get(`/api/admin/planning?from=${day}&to=${day}`, { headers })
  ).json();
  const created = await page.request.post("/api/sessions", {
    headers,
    data: {
      id: uuidv7(),
      groupId: sessions[0].groupId,
      date: day,
      startTime: "23:40",
      endTime: "23:55",
      location: "Site de test",
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  await page.reload();
  const session = page.locator("button:visible", { hasText: "23:40" });
  await expect(session).toBeVisible();
  await page.goto("/admin/fermetures");
  await button("Nouvelle fermeture").click();
  await dialog.getByLabel("Motif").fill("Bassin test en entretien");
  await dialog.getByLabel(/Lieu exact/).fill("Site de test");
  await dialog.getByLabel("Fin incluse").fill(day);
  await dialog.getByLabel("Début").fill(day);
  await button("Enregistrer").click();
  await expect(page.getByRole("heading", { name: "Bassin test en entretien" })).toBeVisible();
  // No new session there meanwhile, nor one that hides its place.
  await page.goto("/");
  await synced(page);
  await button("Séance ponctuelle").click();
  await dialog.getByLabel("Date").fill(day);
  await dialog.getByLabel("Début").fill("21:00");
  await dialog.getByLabel("Fin").fill("22:00");
  const create = dialog.getByRole("button", { name: /^Créer/ });
  await expect(dialog.getByText(/Précise le lieu/)).toBeVisible();
  await expect(create).toBeDisabled();
  await dialog.getByLabel(/^Lieu/).fill("site de test");
  await expect(dialog.getByText("L’établissement est fermé sur ce créneau.")).toBeVisible();
  await dialog.getByLabel(/^Lieu/).fill("Autre site");
  await expect(create).toBeEnabled();
  await page.goto(`/planning?semaine=${day}`);
  await expect(page.getByText("1 séance masquée : lieu fermé.")).toBeVisible();
  await expect(session).toHaveCount(0);
  await page.getByRole("link", { name: "Voir les fermetures" }).click();
  await button("Supprimer").click();
  await dialog.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByText("Aucune fermeture enregistrée.")).toBeVisible();
  await page.goto(`/planning?semaine=${day}`);
  await expect(session).toBeVisible();
  await session.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Supprimer la séance" }).click();
  await dialog.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(session).toHaveCount(0);
  await page.goto("/admin/alertes");
  await button("Nouvelle annonce").click();
  await dialog.getByLabel("Titre").fill("Réunion du club");
  await dialog.getByLabel("Message").fill("Rendez-vous samedi");
  await dialog.getByLabel("Destinataires").selectOption("admin");
  await button("Enregistrer").click();
  await expect(page.getByRole("heading", { name: "Réunion du club" }).first()).toBeVisible();
  await page.reload();
  await expect(dialog.getByText("Rendez-vous samedi")).toBeVisible();
  await button("J’ai lu").click();
  await button("Supprimer").click();
  await dialog.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByText("Aucune annonce.")).toBeVisible();
});

test("coach sees both calls 30 minutes beforehand and switches group", async ({ browser }) => {
  const page = await browser.newPage({
    storageState: AUTH("julien"),
    viewport: { width: 375, height: 720 },
  });
  try {
    const today = toParisDate(new Date().toISOString());
    await page.clock.setFixedTime(new Date(parisToUtcIso(today, "05:30")));
    await page.goto("http://127.0.0.1:3196/");
    const ready = page.getByRole("group", { name: "E2E Reprise iphone-14" });
    await expect(ready.getByText(/^Maintenant/)).toBeVisible();
    await ready.getByRole("link", { name: /Faire l.appel/ }).click();
    const nav = page.getByRole("navigation", { name: "Appels simultanés" });
    await nav.getByRole("link", { name: /E2E Verrou pixel-7/ }).click();
    await expect(page.getByRole("heading", { name: "E2E Verrou pixel-7" })).toBeVisible();
    await expect(nav.getByRole("link", { name: /E2E Reprise iphone-14/ })).toBeVisible();
  } finally {
    await page.close();
  }
});

test("coach submits an idea, group instructions and a private report, admin replies", async ({
  page,
  browser,
}) => {
  const coach = await browser.newPage({
    storageState: AUTH("julien"),
    viewport: { width: 375, height: 720 },
  });
  try {
    const dialog = coach.getByRole("dialog");
    const submit = async (label: string, body: string) => {
      await dialog.getByLabel(label).fill(body);
      await dialog.getByRole("button", { name: "Envoyer" }).click();
      await expect(dialog).toHaveCount(0);
    };
    await coach.goto("http://127.0.0.1:3196/messages");
    await coach.getByRole("button", { name: "Écrire", exact: true }).click();
    await dialog.getByRole("button", { name: /Proposer une idée/ }).click();
    await dialog.getByLabel("Sujet").selectOption("app");
    await submit("Mon idée", "Ajouter un chronomètre");
    await expect(coach.getByText("Ajouter un chronomètre")).toBeVisible();
    await coach.goto("http://127.0.0.1:3196/");
    await coach
      .getByRole("group", { name: "E2E Verrou pixel-7" })
      .getByRole("link", { name: /Faire l.appel/ })
      .click();
    await choose(coach, "Autres actions de l’appel", "Transmettre au groupe");
    await submit("Message", "Préparer les planches");
    await coach.getByRole("button", { name: /^1 consigne/ }).click();
    await expect(dialog.getByText("Préparer les planches")).toBeVisible();
    await coach.keyboard.press("Escape");
    await choose(coach, "Autres actions de l’appel", "Signaler un problème");
    await submit("Que s’est-il passé ?", "Porte du vestiaire bloquée");
    await page.goto("/");
    await expect(
      page.getByRole("navigation", { name: "Navigation principale" }).getByRole("status"),
    ).toBeVisible();
    await page.getByRole("link", { name: /Messages à traiter/ }).click();
    const report = page.getByRole("listitem").filter({ hasText: "Porte du vestiaire bloquée" });
    await expect(report).toContainText("Signalement");
    // « À traiter » stays pressed beside a kind; a second tap on the kind shows everything again.
    const ideas = page.getByRole("button", { name: /^Idées/ });
    await ideas.click();
    await expect(page.getByRole("button", { name: "À traiter" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText("Ajouter un chronomètre")).toBeVisible();
    await expect(report).toHaveCount(0);
    await ideas.click();
    await report.getByRole("button", { name: "Suivi et réponse" }).click();
    const review = page.getByRole("dialog");
    await review.getByLabel("Statut").selectOption("done");
    await review.getByLabel("Réponse (facultative)").fill("Intervention réalisée");
    await review.getByRole("button", { name: "Enregistrer" }).click();
    await expect(report).toHaveCount(0);
    await coach.goto("http://127.0.0.1:3196/messages?vue=signalements");
    await expect(coach.getByText("Intervention réalisée")).toBeVisible();
    const unread = coach.getByLabel("Non lu", { exact: true });
    await expect(unread).toBeVisible();
    await coach.getByRole("button", { name: "Marquer comme lu", exact: true }).click();
    await expect(unread).toHaveCount(0);
    await coach.reload();
    await expect(coach.getByText("Intervention réalisée")).toBeVisible();
    await expect(unread).toHaveCount(0);
  } finally {
    await coach.close();
  }
});

test("the side menu opens the administrator guide", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Aide", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Guide de l’administrateur" })).toBeVisible();
  await page.getByText("Simuler et publier un planning").click();
  await expect(page.getByRole("heading", { name: "Partager une simulation" })).toBeVisible();
});

test("group clearly identifies the lead and substitute, with an accessible release history", async ({
  page,
}) => {
  await page.goto("/admin/versions");
  await expect(page.getByText("AquaPresence 2.42.0")).toBeVisible();
  await expect(page.getByText("AquaPresence 1.0.0")).toBeVisible();
  await page.goto("/groupes");
  await choose(page, "Ajouter", "Un groupe");
  const d = page.getByRole("dialog");
  await d.getByLabel("Nom", { exact: true }).fill("Section loisirs test");
  await d.getByLabel("Titulaire du groupe").selectOption({ label: "Camille Roche" });
  await d.getByLabel("Julien Marais").check();
  await d.getByRole("button", { name: "Enregistrer" }).click();
  await groupList(page)
    .getByRole("link", { name: /^Section loisirs test/ })
    .click();
  const group = page.getByRole("region", { name: "Section loisirs test" });
  await expect(group.getByText("Titulaire Camille Roche · Remplaçant Julien Marais")).toBeVisible();
});
test("admin downloads, verifies a PC backup and checks schedule settings on mobile", async ({
  page,
}) => {
  await page.goto("/admin/sauvegardes");
  await page.getByRole("button", { name: "Sauvegarder sur le serveur" }).click();
  await expect(page.getByText("Sauvegarde vérifiée sur tous les emplacements actifs.")).toBeVisible(
    { timeout: 15_000 },
  ); // written, flushed and read back: as slow as the disk
  await page.getByLabel("Dossier local").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Restaurer depuis le serveur" }).click();
  await page.getByRole("button", { name: "Vérifier la copie serveur" }).click();
  await expect(page.getByText(/Copie vérifiée du/)).toBeVisible({ timeout: 15_000 }); // the disk again
  await page.getByRole("button", { name: "Annuler" }).click();
  await page.getByLabel("Fréquence").selectOption("weekly");
  await expect(page.getByLabel("Jour de la semaine")).toBeVisible();
  await page.getByRole("button", { name: "Sauvegarder sur mon PC" }).click();
  const dialog = page.getByRole("dialog");
  const key = "essai de copie de test";
  await dialog.getByLabel(/Phrase de sauvegarde/).fill(key);
  await dialog.getByLabel("Confirmer la phrase").fill(key);
  await dialog.getByLabel("Mot de passe administrateur actuel").fill("demo-aquapresence");
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /Télécharger le fichier/ }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/\.aqua$/);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Restaurer depuis mon PC" }).click();
  await dialog.getByLabel("Fichier de sauvegarde").setInputFiles(await file.path());
  await dialog.getByLabel(/Phrase de sauvegarde/).fill(key);
  await dialog.getByRole("button", { name: "Vérifier le fichier" }).click();
  await expect(dialog.getByText(/Copie vérifiée du/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Restaurer les données" })).toBeVisible();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("body")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("admin enables MFA and logs in using a backup code", async ({ page }) => {
  await page.context().clearCookies();
  async function login() {
    await page.goto("/profil/double-authentification");
    await page.getByLabel("Identifiant", { exact: true }).fill("second-admin");
    await page.getByLabel("Mot de passe", { exact: true }).fill("demo-aquapresence");
    await page.getByRole("button", { name: "Se connecter" }).click();
  }
  await login();
  await page
    .getByRole("button", { name: "Activer la double authentification", exact: true })
    .click();
  await page.getByLabel("Mot de passe actuel").fill("demo-aquapresence");
  await page.getByRole("button", { name: "Afficher le QR code" }).click();
  const secret = await page.locator("code").innerText();
  const bits = Array.from(secret, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  const otp = String((hash.readUInt32BE(hash[19]! & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
  await page.getByLabel("Code à 6 chiffres").fill(otp);
  await page.getByRole("button", { name: "Confirmer l’activation" }).click();
  const codes = page.locator("ul.font-mono li");
  await expect(codes).toHaveCount(10);
  const backup = await codes.first().innerText();
  await page.context().clearCookies();
  await login();
  await page.getByLabel("Code de vérification ou de secours").fill(backup);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(
    page.getByRole("button", { name: "Désactiver la double authentification" }),
  ).toBeVisible();
});
test("admin saves, reopens, publishes and withdraws a season simulation", async ({ page }) => {
  await page.goto("/admin/prevision");
  await page.getByRole("checkbox", { name: /E2E Appel iphone-14/ }).check();
  await page.locator("summary").filter({ hasText: "Camille Roche" }).click();
  await page.getByRole("button", { name: "Reprendre les ouvertures" }).click();
  await page.getByText("Options avancées · JSON").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Enregistrer les critères" }).click();
  const file = await (await download).path();
  const input = page.locator('input[type="file"][accept=".json"]');
  await input.setInputFiles(file);
  await expect(page.getByRole("checkbox", { name: /E2E Appel iphone-14/ })).toBeChecked();
  await page.getByLabel("Nom du scénario").fill("Rentrée de test");
  await page.getByRole("button", { name: "Enregistrer un nouveau scénario" }).click();
  await expect(page.getByText("Scénario enregistré · version 1")).toBeVisible();
  await page.reload();
  await page.getByLabel("Scénario enregistré").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Charger les paramètres" }).click();
  await expect(page.getByText(/Version 1 chargée/)).toBeVisible();
  await page.getByRole("button", { name: "Calculer le planning" }).click();
  await page.getByRole("button", { name: "Garder pour comparer" }).click();
  await expect(page.getByText("Comparaison · 1 / 3")).toBeVisible();
  await page.locator("button[draggable=true]").first().click();
  await page.getByRole("button", { name: "Fixer ce créneau" }).click();
  await expect(page.getByText("Créneaux fixes · 1")).toBeVisible();
  await page.getByRole("button", { name: "Calculer le planning" }).click();
  await expect(page.getByText("Fixé", { exact: true })).toBeVisible();
  const publish = page.getByRole("button", { name: /Publier les/ });
  await expect(publish).toBeDisabled();
  await page.getByLabel("Nom de publication").fill("Essai de retrait");
  await page.getByRole("checkbox", { name: /J’ai vérifié les dates/ }).check();
  await publish.click();
  await expect(page.getByText(/séances ajoutées/)).toBeVisible();
  await page.locator("summary").filter({ hasText: "Publications de la saison" }).click();
  await page.getByRole("button", { name: "Préparer le retrait" }).click();
  await expect(page.getByText(/0 protégées/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmer le retrait" }).click();
  await expect(page.getByText(/séances retirées/)).toBeVisible();
});

test("coach reads a seasonal report and individual breakdown within their team", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  const coach = await browser.newPage({ storageState: AUTH("julien") });
  try {
    await coach.goto(new URL("/historique", page.url()).href);
    await expect(coach.getByLabel("Période", { exact: true })).toHaveValue("season");
    const select = coach.getByLabel("Régularité", { exact: true });
    await expect(coach.getByRole("heading", { name: "Taux de présence" })).toBeVisible();
    await expect(coach.getByText(/couvre les 30 derniers jours/)).toBeVisible();
    const option = select.locator("option").filter({ hasText: "Débutants A" }).first();
    await expect(option).toBeAttached();
    await select.selectOption((await option.getAttribute("value"))!);
    await expect(coach.getByText(/séances du groupe actuel/)).toBeVisible();
    await expect(select.locator("option").filter({ hasText: "Compétition Seniors" })).toHaveCount(
      0,
    );
  } finally {
    await coach.close();
  }
});

test("external copies show their encryption state and an unusable key", async ({ page }) => {
  let encryption = "off";
  const settings = (base: object) => ({
    ...base,
    configurationError: false,
    encryption,
    policy: { frequency: "daily", time: "03:00", weekday: 1, keepDays: 14, targets: ["NAS2"] },
    destinations: [
      { id: "local", available: true },
      {
        id: "NAS2",
        available: true,
        status: {
          lastSuccess: "2026-12-20T03:00:00.000Z",
          lastAttempt: "2026-12-20T03:00:00.000Z",
          encrypted: encryption === "on",
        },
      },
    ],
  });
  await page.route("**/api/admin/backup-schedule", (route) =>
    route.fulfill({ json: settings({}) }),
  );
  await page.route("**/api/admin/supervision", async (route) => {
    const real = await (await route.fetch()).json();
    return route.fulfill({ json: { ...real, backups: settings(real.backups) } });
  });
  await page.goto("/admin/sauvegardes");
  await expect(page.getByText("Copie non chiffrée")).toBeVisible();
  await expect(page.getByText(/Les copies externes sont lisibles/)).toBeVisible();
  encryption = "on";
  await page.reload();
  await expect(page.getByText("Copie chiffrée", { exact: true })).toBeVisible();
  await expect(page.getByText(/Les copies externes sont lisibles/)).toHaveCount(0);
  encryption = "error";
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "BACKUP_KEY_FILE" })).toBeVisible();
  await page.goto("/admin/supervision");
  await expect(page.getByText(/Clé de chiffrement des copies externes/)).toBeVisible();
});

test("backup settings ask for a recent identity check and keep the entry", async ({ browser }) => {
  // Own session: confirming an identity replaces the current one, shared by the other tests.
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3196",
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto("/connexion");
  await page.getByLabel("Identifiant").fill("admin");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-aquapresence");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/connexion/);
  await page.goto("/admin/sauvegardes");
  const stale = "**/api/admin/backup-schedule";
  await page.route(stale, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 403,
          json: { error: { code: "FORBIDDEN", message: "Action sensible" } },
        })
      : route.continue(),
  );
  const days = page.getByLabel("Conservation en jours");
  await days.fill("21");
  const save = page.getByRole("button", { name: "Enregistrer la planification" });
  await save.click();
  await expect(page.getByText("Action sensible")).toBeVisible();
  await page.unroute(stale);
  await page.getByText("Confirmer mon identité").click();
  await page.getByLabel("Ton mot de passe").fill("demo-aquapresence");
  await page.getByRole("button", { name: "Vérifier", exact: true }).click();
  await expect(page.getByText(/Identité confirmée pour cinq minutes/)).toBeVisible();
  await expect(days).toHaveValue("21");
  await save.click();
  await expect(page.getByText("Planification enregistrée.")).toBeVisible();

  // Same rule in the bin, for an account with a second factor.
  await page.goto("/groupes");
  await choose(page, tools, "Corbeille");
  const bin = page.getByRole("dialog");
  await page.route("**/api/admin/trash/delay", (route) =>
    route.fulfill({
      status: 403,
      json: { error: { code: "FORBIDDEN", message: "Action sensible" } },
    }),
  );
  await bin.getByText(/Délai avant purge/).click();
  await bin.getByLabel("Jours de protection des prochains retraits").fill("45");
  await bin.getByRole("button", { name: "Enregistrer le délai" }).click();
  await expect(bin.getByText("Action sensible")).toBeVisible();
  await page.unroute("**/api/admin/trash/delay");
  const codes: unknown[] = [];
  await page.route("**/api/auth/login", (route) => {
    codes.push(route.request().postDataJSON().otp);
    return codes.length === 1 ? route.fulfill({ json: { mfaRequired: true } }) : route.continue();
  });
  await bin.getByText("Confirmer mon identité").click();
  await bin.getByLabel("Ton mot de passe").fill("demo-aquapresence");
  await bin.getByRole("button", { name: "Vérifier", exact: true }).click();
  await bin.getByLabel("Code de vérification ou de secours").fill("123456");
  await bin.getByRole("button", { name: "Vérifier", exact: true }).click();
  await expect(bin.getByText(/Identité confirmée pour cinq minutes/)).toBeVisible();
  expect(codes).toEqual([undefined, "123456"]);
  await expect(bin.getByLabel("Jours de protection des prochains retraits")).toHaveValue("45");
  await bin.getByRole("button", { name: "Enregistrer le délai" }).click();
  await expect(bin.getByText("Délai enregistré pour les prochains retraits.")).toBeVisible();
  await context.close();
});

test("supervision, global search and filtered export on desktop", async ({ page }) => {
  await page.goto("/admin/supervision");
  await expect(page.getByText("Dernières copies vérifiées")).toBeVisible();
  await expect(page.getByText(/Aucune copie hors du serveur/)).toBeVisible();
  const security = page.getByRole("listitem").filter({ hasText: "Copie de sauvegarde hors du" });
  await expect(security).toContainText("À vérifier");
  await page.getByRole("link", { name: "Rechercher dans le club" }).click();
  await page.getByRole("searchbox").fill("debutants a");
  await page.getByRole("button", { name: "Chercher" }).click();
  await expect(page.getByRole("link", { name: "Débutants A", exact: true })).toBeVisible();
  await page.goto("/historique");
  await page.getByLabel("Groupe", { exact: true }).selectOption({ label: "Débutants A" });
  await page.getByLabel("Période", { exact: true }).selectOption("quarter");
  await page.getByRole("button", { name: "Exporter" }).click();
  const sheet = page.getByRole("dialog", { name: "Exporter les présences" });
  await expect(sheet.getByText("Débutants A", { exact: true }).first()).toBeVisible();
  await expect(sheet.getByText(/^Tous les entraîneurs · du 01\//)).toBeVisible();
});
test("coach reaches replacements and personal planning on phone", async ({ page, browser }) => {
  await page.goto("/");
  const phone = await browser.newPage({
    storageState: AUTH("julien"),
    viewport: { width: 360, height: 740 },
  });
  try {
    await phone.goto(new URL("/", page.url()).href);
    await phone.getByRole("link", { name: "Plus" }).click();
    await phone.getByRole("link", { name: /Mon profil/ }).click();
    await phone.getByRole("link", { name: "Mon relevé d’heures" }).click();
    const ownSheet = phone.getByRole("button", { name: "Télécharger le relevé PDF" });
    await expect(ownSheet).toBeVisible();
    const pdf = phone.waitForEvent("download");
    await ownSheet.click();
    expect((await pdf).suggestedFilename()).toMatch(/releve-.*\.pdf/);
    const tabs = phone.getByRole("navigation", { name: "Onglets" });
    // Typed hours are not lost by a tap on the menu, the back button or another month.
    const questions: string[] = [];
    let leave = false;
    phone.on("dialog", (d) => {
      questions.push(d.message());
      void (leave ? d.accept() : d.dismiss());
    });
    await phone.getByRole("button", { name: "Ajouter des heures exceptionnelles" }).click();
    await phone.getByLabel("Intitulé").fill("Réunion");
    await tabs.getByRole("link", { name: "Messages" }).click();
    await expect.poll(() => questions.length).toBe(1);
    await phone.goBack();
    await expect.poll(() => questions.length).toBe(2);
    await phone.getByLabel("Mois du relevé").fill("2026-01");
    await expect.poll(() => questions.length).toBe(3);
    expect(questions[0]).toMatch(/^Quitter sans enregistrer/);
    await expect(phone).toHaveURL(/\/profil\/heures$/);
    await expect(phone.getByLabel("Intitulé")).toHaveValue("Réunion");
    leave = true;
    await tabs.getByRole("link", { name: "Messages" }).click();
    await phone.getByRole("link", { name: "Remplacements" }).click();
    await phone.getByText("Mes disponibilités pour le planning annuel").click();
    await phone.getByLabel("Limiter le calcul à mes disponibilités").check();
    await expect(phone.getByText(/Sans plage, tu ne seras proposé/)).toBeVisible();
    await phone
      .getByRole("button", { name: /Ajouter une plage/ })
      .first()
      .click();
    await phone.getByRole("button", { name: "Enregistrer mes disponibilités" }).click();
    await expect(phone.getByText("Disponibilités enregistrées.")).toBeVisible();
    await phone.getByLabel("Limiter le calcul à mes disponibilités").uncheck();
    await phone.getByRole("button", { name: "Enregistrer mes disponibilités" }).click();
    await expect(phone.getByText("Disponibilités enregistrées.")).toBeVisible();
    await phone.getByText("Mes disponibilités pour le planning annuel").click();
    await phone.getByText("Déclarer une indisponibilité").click();
    await phone.getByRole("button", { name: "Envoyer les demandes" }).click();
    await phone.getByRole("button", { name: "Vérifier les séances" }).first().click();
    await expect(phone.getByText("Aucune nouvelle séance à couvrir.")).toBeVisible();
    await phone.getByRole("button", { name: "Annuler l’indisponibilité" }).first().click();
    await phone.goto(new URL("/admin/supervision", page.url()).href);
    await expect(phone).toHaveURL(new URL("/", page.url()).href);
  } finally {
    await phone.close();
  }
});

test("admin opens the read-only enrollment diagnostic on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/groupes");
  await choose(page, tools, "Vérifier les inscriptions");
  const panel = page.getByRole("dialog");
  await expect(panel.getByText("Personnes provisoires")).toBeVisible();
  await expect(panel.getByText(/Homonymes à examiner/)).toBeVisible();
  await expect(panel.getByRole("button", { name: /fusionner/i })).toHaveCount(0);
});

test("admin dates a profile, opens its attendance history and registers another group on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/groupes");
  await page.getByRole("link", { name: /E2E Online iphone-14/ }).click();
  await choose(page, /^E2E01/, "Dossier individuel");
  const panel = page.getByRole("dialog");
  await expect(panel.getByText("Régularité par mois")).toBeVisible();
  await panel.getByText("Gérer les inscriptions").click();
  await panel.getByLabel("Ajouter une inscription ou un autre groupe").check();
  const target = panel.getByLabel("Groupe de destination");
  const choice = target.locator("option").filter({ hasText: "Débutants A" }).first();
  await target.selectOption((await choice.getAttribute("value"))!);
  const duplicates = panel.getByLabel("Fiches de même nom à vérifier");
  if (await duplicates.count()) await duplicates.selectOption("new");
  await panel.getByRole("button", { name: "Enregistrer les inscriptions" }).click();
  await expect(panel.getByText("Inscriptions enregistrées.")).toBeVisible();
  const linked = panel.getByText("Débutants A", { exact: true });
  await expect(linked).toBeVisible();
  await panel.getByText("Gérer les inscriptions").click();
  await panel.getByRole("button", { name: "Séparer cette fiche" }).click();
  await panel.getByRole("button", { name: "Confirmer la séparation" }).click();
  await expect(linked).toHaveCount(0);
  await panel.getByText("Gérer les inscriptions").click();
  await panel.getByLabel("Ajouter une inscription ou un autre groupe").check();
  await target.selectOption((await choice.getAttribute("value"))!);
  const dated = duplicates
    .locator("option")
    .filter({ hasText: /\d{2}\/\d{2}\/\d{4}/ })
    .first();
  await duplicates.selectOption((await dated.getAttribute("value"))!);
  await expect(panel.getByText(/Dates conservées/)).toBeVisible();
  await panel.getByLabel(/Je confirme que ces deux fiches/).check();
  await panel.getByRole("button", { name: "Enregistrer les inscriptions" }).click();
  await expect(linked).toBeVisible();
});

test("admin puts a swimmer on another group's list for one weekday only", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/groupes");
  await page.getByRole("link", { name: /E2E Online iphone-14/ }).click();
  await choose(page, /^E2E06/, "Ajouter à un autre groupe");
  const panel = page.getByRole("dialog");
  const target = panel.getByLabel("Groupe de destination");
  const choice = target.locator("option").filter({ hasText: "Débutants A" }).first();
  await target.selectOption((await choice.getAttribute("value"))!);
  const duplicates = panel.getByLabel("Fiches de même nom à vérifier");
  if (await duplicates.count()) await duplicates.selectOption("new");
  const days = panel.getByRole("group", { name: "Jours · Débutants A" });
  await days.getByRole("button", { name: "mercredi" }).click();
  await expect(days.getByText("Dans l’appel le mercredi seulement.")).toBeVisible();
  await days.scrollIntoViewIfNeeded();
  await panel.getByRole("button", { name: "Enregistrer les inscriptions" }).click();
  await expect(panel.getByText("Inscriptions enregistrées.")).toBeVisible();
  await expect(panel.getByText(/· le mercredi seulement$/)).toBeVisible();
  await page.goto("/groupes");
  await page.getByRole("link", { name: /^Débutants A/ }).click();
  await expect(page.getByText(/· le mercredi seulement$/)).toBeVisible();
});

test("admin manages capacity, waiting order and a free-place alert", async ({ page }) => {
  await page.goto("/groupes");
  await choose(page, "Ajouter", "Un groupe");
  await page.getByLabel("Nom", { exact: true }).fill("Place test");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(groupList(page).getByRole("link", { name: /^Place test/ })).toBeVisible();
  await page.getByRole("link", { name: "Liste d’attente et stages" }).click();
  await page.getByRole("button", { name: /Place test.*Gérer les places/ }).click();
  const panel = page.getByRole("dialog");
  await panel.getByText("Régler la capacité").click();
  await panel.getByLabel("Maximum autorisé").fill("3");
  await panel.getByLabel("Minimum souhaité").fill("2");
  await panel.getByRole("button", { name: "Enregistrer la capacité" }).click();
  await expect(panel.getByText("Capacité enregistrée.")).toBeVisible();
  await panel.getByText("Nouvelle demande").click();
  await panel.getByLabel("Nom", { exact: true }).fill("Essai");
  await panel.getByLabel("Prénom", { exact: true }).fill("Test");
  await panel.getByRole("button", { name: "Ajouter à la file" }).click();
  await expect(panel.getByText("1 · Test Essai")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Places libres avec une file/ })).toBeVisible();
  await page.goto("/profil/alertes");
  const name = "Place disponible en liste d’attente";
  await page.getByRole("checkbox", { name }).check();
  await page.getByRole("link", { name }).first().click();
  await expect(page).toHaveURL(/\/admin\/inscriptions$/);
  await expect(page.getByRole("button", { name: /Place test.*Gérer les places/ })).toBeVisible();
  await page.goto("/profil/alertes");
  await page.getByRole("checkbox", { name }).uncheck();
});

test("venue directory requires a preview, confirms and reloads a pool", async ({ page }) => {
  await page.goto("/admin/fermetures");
  await page.getByRole("button", { name: "Gérer les lieux" }).click();
  const add = page.getByRole("button", { name: "Ajouter un lieu" });
  await add.click();
  await page.getByLabel("Nom du lieu").fill("Site Aqua Test");
  await add.click();
  await page.getByLabel("Type de lieu").selectOption("pool");
  await page.getByLabel("Nom du lieu").fill("Bassin Aqua Test");
  await page.getByLabel("Site de rattachement").selectOption({ label: "Site Aqua Test" });
  await page.getByLabel(/Nageurs simultanés/).fill("42");
  await page.getByRole("button", { name: "Vérifier les correspondances" }).click();
  const save = page.getByRole("button", { name: "Confirmer le répertoire" });
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: /J’ai vérifié les anciens noms/ }).check();
  await save.click();
  await expect(page.getByText("Répertoire enregistré.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Gérer les lieux" }).click();
  await page.getByRole("button", { name: "Bassin · Bassin Aqua Test" }).click();
  await expect(page.getByLabel(/Nageurs simultanés/)).toHaveValue("42");
});

test("admin opens supervision limits and requires explicit club confirmation", async ({ page }) => {
  await page.goto("/admin/prevision");
  await page.getByRole("button", { name: "Règles d’encadrement" }).click();
  await page.getByLabel("Appliquer les règles du club").check();
  await page.getByLabel("Groupes simultanés par coach").fill("2");
  await page.getByLabel("Nageurs simultanés par coach").fill("20");
  const save = page.getByRole("button", { name: "Enregistrer les règles" });
  await expect(save).toBeDisabled();
  await page.getByLabel(/Je confirme les règles/).check();
  await expect(save).toBeEnabled();
  await page.getByLabel("Trajet entre sites (min)").fill("15");
  await expect(save).toBeDisabled();
});

test("admin prepares multiple camp days with separate instructors", async ({ page }) => {
  await page.goto("/admin/inscriptions");
  await page.getByRole("button", { name: "Stages", exact: true }).click();
  await page.getByRole("button", { name: "Préparer un stage" }).click();
  await page.getByLabel("Nom du stage").fill("Vacances de test");
  await page.getByLabel("Lieu du cours").fill("Bassin du stage");
  await page.getByLabel("Intervenant", { exact: true }).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Ajouter le lendemain" }).click();
  await expect(page.getByLabel("Date du cours")).toHaveCount(2);
  await page.getByLabel("Intervenant", { exact: true }).last().selectOption({ index: 2 });
  await expect(page.getByLabel("Lieu du cours").last()).toHaveValue("Bassin du stage");
  await expect(page.getByRole("button", { name: "Vérifier le stage" })).toBeDisabled();
});

test("admin opens attendance watch thresholds in history", async ({ page }) => {
  await page.goto("/historique");
  await page.getByRole("link", { name: "Absences", exact: true }).click();
  await page.getByText("Seuils d’assiduité du club").click();
  await expect(page.getByLabel("Absences consécutives")).toHaveValue("3");
  await page.getByLabel("Absences excusées", { exact: true }).selectOption("break");
  await page.getByRole("button", { name: "Enregistrer les seuils" }).click();
  await expect(page.getByText("Suivi mis à jour.")).toBeVisible();
});

test("admin budgets a season and downloads its activity PDF", async ({ page }) => {
  await page.goto("/historique");
  await page.getByRole("link", { name: "Saison", exact: true }).click();
  await page.getByLabel("Budget de la saison (€)").fill("15000");
  await page.getByRole("button", { name: "Enregistrer le budget" }).click();
  await expect(page.getByText("Suivi des bilans actualisé.")).toBeVisible();
  await expect(page.getByText("Heures validées avec corrections")).toBeVisible();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger le bilan PDF" }).click();
  expect((await pending).suggestedFilename()).toMatch(/^bilan-.*\.pdf$/);
});

test("calendar requires explicit opt-in and permits immediate revocation", async ({ page }) => {
  await page.goto("/profil/agenda");
  const create = page.getByRole("button", { name: "Créer le lien privé" });
  await expect(create).toBeDisabled();
  await page.getByLabel(/Toute personne ou service/).check();
  await create.click();
  const link = page.getByLabel("Lien privé à conserver maintenant");
  await expect(link).toHaveValue(/\.ics$/);
  const url = await link.inputValue();
  expect((await page.request.get(url)).status()).toBe(200);
  await page.getByRole("button", { name: "Révoquer le lien" }).click();
  await expect(create).toBeDisabled();
  expect((await page.request.get(url)).status()).toBe(404);
});

test("optional alerts survive denied permission and can be turned off on this device", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "denied", requestPermission: async () => "denied" },
    });
  });
  await page.goto("/profil/alertes");
  const messages = page.getByRole("checkbox", { name: "Messages non lus" });
  await expect(messages).not.toBeChecked();
  await messages.check();
  await page.getByRole("button", { name: "Autoriser les notifications système" }).click();
  await expect(page.getByText(/indisponibles ou refusées/)).toBeVisible();
  await page.reload();
  await expect(messages).toBeChecked();
  await page.getByRole("button", { name: "Désactiver toutes mes alertes" }).click();
  await expect(messages).not.toBeChecked();
});

test("verrou local lié à l’appareil, reprise hors ligne et retrait", async ({ page, context }) => {
  const origin = "http://localhost:3196";
  const [session] = await context.cookies("http://127.0.0.1:3196");
  await context.addCookies([{ name: session.name, value: session.value, url: origin }]);
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
      defaultBackupEligibility: false,
    },
  });
  await page.goto(origin + "/profil/verrou");
  const title = page.getByRole("heading", { name: "Verrouillage", exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Activer sur cet appareil").click();
  await expect(button("Verrouiller maintenant")).toBeVisible();
  await expect(title).toBeVisible();
  await page.reload();
  await expect(title).toHaveCount(0);
  await button("Déverrouiller").click();
  // An open window neither blocks the lock screen nor loses its state.
  await button("Se déconnecter").click();
  const dialog = page.getByRole("dialog", { name: "Se déconnecter ?" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("aq:lock")));
  await expect(dialog).toBeHidden();
  await expect(title).toBeHidden();
  await button("Déverrouiller").click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await button("Verrouiller maintenant").click();
  await context.setOffline(true);
  await button("Déverrouiller").click();
  await expect(button("Verrouiller maintenant")).toBeVisible();
  await context.setOffline(false);
  await button("Retirer le verrouillage").click();
  await expect(button("Activer sur cet appareil")).toBeVisible();
  await page.reload();
  await expect(button("Activer sur cet appareil")).toBeVisible();
});

test("appareil perdu et déconnexion d’un compte, après confirmation", async ({ page }) => {
  // Mocked writes: a real revocation would sign the other scenarios out.
  const sent: { url: string; body: unknown }[] = [];
  await page.route(/\/sessions\/revoke$|\/sign-out$/, async (route) => {
    const req = route.request();
    sent.push({ url: new URL(req.url()).pathname, body: req.postDataJSON() });
    return route.fulfill({ json: { ok: true, count: 1 } });
  });
  await page.goto("/profil/appareils");
  await page.getByRole("button", { name: "J’ai perdu un appareil" }).click();
  const lost = page.getByRole("dialog", { name: "Effacer tes autres appareils ?" });
  await lost.getByRole("button", { name: "Annuler" }).click();
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "J’ai perdu un appareil" }).click();
  await lost.getByRole("button", { name: "Effacer", exact: true }).click();
  await expect(page.getByText(/Accès des autres appareils retirés/)).toBeVisible();
  expect(sent[0]!.body).toEqual({ lost: true, alerts: null, lock: null });

  await page.goto("/admin/entraineurs");
  const manage = page.getByRole("button", { name: /^Gérer le compte de/ });
  await page.getByLabel("Filtrer les comptes").selectOption("coach");
  await manage.first().click();
  await page.getByRole("button", { name: "Déconnecter tous ses appareils" }).click();
  await page.getByRole("button", { name: "Déconnecter", exact: true }).click();
  await expect(page.getByText("Tous les appareils de ce compte sont déconnectés.")).toBeVisible();
  expect(sent[1]!.url).toMatch(/^\/api\/admin\/users\/[0-9a-f-]+\/sign-out$/);
  expect(sent[1]!.body).toEqual({ erase: false });
  await manage.first().click();
  await page.getByRole("button", { name: "Effacer ses appareils (perte ou vol)" }).click();
  await expect(page.getByText(/Les saisies non envoyées seront perdues/)).toBeVisible();
  await page.getByRole("button", { name: "Effacer", exact: true }).click();
  await expect(page.getByText(/Leur effacement est demandé/)).toBeVisible();
  expect(sent[2]!.body).toEqual({ erase: true });
});

test("abonnement volontaire, préférences et retrait avec service de notification simulé", async ({
  page,
}) => {
  const origin = "http://127.0.0.1:3196";
  const endpoint = "https://web.push.apple.com/test";
  const registered = { id: "test", created: new Date().toISOString() };
  let active = false;
  let preferences: string[] = [];
  await page.route("**/api/devices**", async (route) => {
    const req = route.request();
    if (req.url().endsWith("/alerts")) {
      expect(req.postDataJSON().sub.endpoint).toBe(endpoint);
      preferences = req.postDataJSON().prefs.active;
      active = true;
      return route.fulfill({ json: { id: "test" } });
    }
    if (req.url().endsWith("/remove")) {
      expect(req.postDataJSON()).toEqual({ kind: "alerts", id: "test" });
      active = false;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({
      json: { key: "AA", origin, locks: [], alerts: active ? [registered] : [] },
    });
  });
  await page.addInitScript((endpoint) => {
    const sub = { toJSON: () => ({ endpoint }), unsubscribe: async () => true };
    const reg = {
      active: true,
      showNotification: async () => {},
      getNotifications: async () => [],
      pushManager: { subscribe: async () => sub, getSubscription: async () => sub },
    };
    Object.defineProperty(navigator.serviceWorker, "getRegistration", { value: async () => reg });
    Object.defineProperty(window, "Notification", {
      value: { permission: "granted", requestPermission: async () => "granted" },
    });
  }, endpoint);
  await page.goto("/profil/alertes");
  await page.getByText("Messages non lus", { exact: true }).first().click();
  await page.getByRole("button", { name: "Autoriser les notifications système" }).click();
  await page.getByRole("button", { name: "Recevoir même application fermée" }).click();
  await expect(page.getByText("Notifications à distance activées.", { exact: true })).toBeVisible();
  expect(preferences).toEqual(["message"]);
  await page.getByText("Appel à terminer", { exact: true }).first().click();
  await expect.poll(() => preferences).toContain("missed");
  await page.getByRole("button", { name: "Désactiver toutes mes alertes" }).click();
  await expect.poll(() => active).toBe(false);
});

test("right-click removes one or several sessions without a reason and puts them back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.share = (data) => {
      document.title = String(data?.text);
      return Promise.resolve();
    };
  });
  await page.goto("/planning");
  const session = page
    .getByRole("row", { name: /E2E Retrait desktop/ })
    .getByRole("button")
    .first();
  const menu = page.getByRole("menu");
  await session.click({ button: "right" });
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Keyboard only: the menu key, then the last entry.
  await session.focus();
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Supprimer la séance" })).toBeFocused();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Supprimer la séance ?" });
  await expect(sheet).toContainText("Aucun motif n’est demandé");
  await sheet.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByText("1 séance supprimée.")).toBeVisible();
  await expect(session).toHaveCount(0);
  await page.getByRole("button", { name: "Prévenir" }).click();
  const message = page.getByRole("dialog", { name: "Message à partager" });
  await expect(message.getByLabel("Message")).toHaveValue(
    /la séance « E2E Retrait desktop » du .+ est annulée\.$/,
  );
  await message.getByLabel("Message").fill("Pas de séance ce soir");
  await message.getByRole("button", { name: "Partager" }).click();
  await expect(page).toHaveTitle("Pas de séance ce soir");
  await page.reload(); // the way back does not depend on the message
  await page.getByText("Séances supprimées cette semaine (1)").click();
  await page.getByRole("button", { name: /^Rétablir E2E Retrait desktop/ }).click();
  await expect(page.getByText("1 séance rétablie.")).toBeVisible();
  await expect(session).toBeVisible();

  await session.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Sélectionner la semaine du groupe" }).click();
  const bar = page.getByRole("group", { name: "Séances sélectionnées" });
  await expect(bar).toContainText("1 séance sélectionnée");
  await expect(session).toHaveAttribute("aria-pressed", "true");
  await session.click();
  await expect(bar.getByRole("button", { name: "Supprimer" })).toBeDisabled();
  await session.click();
  await bar.getByRole("button", { name: "Supprimer" }).click();
  await sheet.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("button", { name: "Rétablir", exact: true }).click();
  await expect(session).toBeVisible();

  // Two weeks ahead, the roll call is not on the device: no dead end in the menu.
  await page.getByRole("button", { name: "Semaine suivante" }).click();
  await page.getByRole("button", { name: "Semaine suivante" }).click();
  await page.getByRole("table").getByRole("button").first().click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Fiche du groupe" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Ouvrir l’appel" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cette semaine" }).click();

  // A left click opens the session beside the week, with the same removal.
  await session.click();
  await page.getByRole("button", { name: "Supprimer la séance" }).click();
  await sheet.getByRole("button", { name: "Annuler" }).click();
  await expect(session).toBeVisible();
});

test("accounts and groups offer their actions by right-click", async ({ page }) => {
  await page.goto("/admin/entraineurs");
  await page.getByRole("listitem").filter({ hasText: "camille" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Désactiver le compte" }).click();
  const confirm = page.getByRole("dialog", { name: "Désactiver ce compte ?" });
  await confirm.getByRole("button", { name: "Annuler" }).click();

  await page.goto("/groupes");
  const group = groupList(page).getByRole("link", { name: /^E2E Retrait desktop/ });
  await group.click({ button: "right" });
  await page.mouse.click(5, 5); // outside
  await expect(page.getByRole("menu")).toHaveCount(0);
  await group.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ouvrir le groupe" }).click();
  await page.getByRole("button", { name: /^E2E01/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Archiver" }).click();
  await expect(page.getByRole("dialog", { name: "Archiver ce nageur ?" })).toBeVisible();
});

test("the office edits a session, assigns several and reminds a forgotten call", async ({
  page,
}) => {
  await page.goto("/planning");
  const cells = page.getByRole("row", { name: /E2E Bassin desktop/ }).getByRole("button");
  const today = cells.filter({ hasText: "00:00" });
  await today.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Modifier l’horaire, le lieu ou la note" }).click();
  const edit = page.getByRole("dialog", { name: "Modifier la séance" });
  await edit.getByLabel("Fin").fill("00:00");
  await expect(edit.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await edit.getByLabel("Fin").fill("23:58");
  await edit.getByLabel("Lieu (facultatif)").fill("Petit bassin");
  await edit.getByLabel("Note pour l’entraîneur (facultatif)").fill("Prévoir les palmes");
  await edit.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(/^Séance du .* modifiée\.$/)).toBeVisible();

  await today.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Sélectionner la semaine du groupe" }).click();
  await page
    .getByRole("group", { name: "Séances sélectionnées" })
    .getByRole("button", { name: "Affecter" })
    .click();
  const assign = page.getByRole("dialog", { name: /^Affecter/ });
  await expect(assign.getByRole("button", { name: "Appliquer" })).toBeDisabled();
  await assign.getByRole("radio", { name: "Julien" }).check();
  await assign.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByText(/séances? mises? à jour\./)).toBeVisible();
  await expect(today).toContainText("Julien");
  await today.click();
  const beside = page.getByRole("region", { name: "Séance choisie" });
  await expect(beside.getByText("Prévoir les palmes")).toBeVisible();
  await expect(
    beside.getByRole("button", { name: "Modifier l’horaire, le lieu ou la note" }),
  ).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: /Appels oubliés/ }).click();
  await page.getByRole("button", { name: /^Relancer l’équipe E2E Bassin desktop/ }).click();
  const message = page.getByRole("dialog", { name: "Écrire à un groupe" });
  await expect(message.getByLabel("Message")).toHaveValue(/reste à terminer/);
  await message.getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByText("Relance envoyée à l’équipe du groupe.")).toBeVisible();
  await page
    .getByRole("listitem")
    .filter({ hasText: "E2E Bassin desktop" })
    .getByRole("link", { name: "Ouvrir l’appel" })
    .click();
  await expect(page.getByRole("button", { name: /^1 consigne/ })).toBeVisible();
});

test("a slot is created on several days at once", async ({ page }) => {
  await page.goto("/groupes");
  await groupList(page)
    .getByRole("link", { name: /^E2E Bassin desktop/ })
    .click();
  await page.getByRole("tab", { name: /^Créneaux/ }).click();
  await page.getByRole("button", { name: "Ajouter un créneau" }).click();
  const sheet = page.getByRole("dialog", { name: "Nouveau créneau" });
  const save = sheet.getByRole("button", { name: "Enregistrer" });
  await expect(save).toBeDisabled();
  for (const day of ["Lundi", "Jeudi"]) await sheet.getByRole("checkbox", { name: day }).check();
  await save.click();
  await expect(page.getByText("2 créneaux ajoutés.")).toBeVisible();
  for (const day of ["Lundi", "Jeudi"])
    await expect(page.getByText(`${day} · 18:00–19:00`)).toBeVisible();
});

test("a public holiday is proposed, closes nothing until saved, and the week prints", async ({
  page,
}) => {
  await page.goto("/admin/fermetures");
  await expect(page.getByText("Aucune fermeture enregistrée.")).toBeVisible();
  const idea = page.getByRole("button", { name: /Préparer la fermeture : Jour férié · Fête nat/ });
  await expect(page.getByText("Vacances d’été")).toHaveCount(0);
  await page.getByLabel("Zone scolaire du club").selectOption("B");
  await expect(page.getByText(/^Vacances d/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Zone scolaire du club")).toHaveValue("B"); // kept on this device

  await idea.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Motif")).toHaveValue("Jour férié · Fête nationale");
  await expect(sheet.getByLabel("Début")).toHaveValue(/-07-14$/);
  await expect(sheet.getByLabel("Fin incluse")).toHaveValue(/-07-14$/);
  await sheet.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByText("Aucune fermeture enregistrée.")).toBeVisible();
  await idea.click();
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { name: "Jour férié · Fête nationale" })).toBeVisible();
  await expect(idea).toHaveCount(0);
  await page.getByRole("button", { name: "Prévenir" }).click();
  await expect(sheet.getByLabel("Message")).toHaveValue(
    /14 juillet\.\nLieu : tous les sites\.\nMotif : Jour férié · Fête nationale\./,
  );
  await sheet.getByRole("button", { name: "Fermer la fenêtre" }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await sheet.getByRole("button", { name: "Supprimer" }).click();
  await expect(idea).toBeVisible();

  await page.goto("/planning");
  const week = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  expect((await week).suggestedFilename()).toMatch(/^planning-\d{4}-\d\d-\d\d\.pdf$/);
  const sheetPdf = page.waitForEvent("download");
  await page.getByRole("button", { name: /10:00/ }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Feuille d’appel à imprimer" }).click();
  expect((await sheetPdf).suggestedFilename()).toMatch(/^appel-.*\.pdf$/);
});

test("lanes: switched on, set by group and by day, changed for one session, switched off", async ({
  page,
}) => {
  const lane = (n: number, of = page.getByRole("dialog")) =>
    of.getByRole("button", { name: new RegExp(`^Ligne ${n}(,|$)`) });
  const group = (name: string) =>
    page.getByRole("group", { name: `Lignes habituelles · ${name}`, exact: true });
  await page.goto("/");
  await expect(card(page, "E2E Lignes")).toBeVisible();
  await expect(page.getByText(/Lignes? \d/)).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("link", { name: "Planning", exact: true })
    .click();
  await page.getByRole("link", { name: "Lignes d’eau", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bassins" })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Utiliser les lignes d’eau" }).check();
  await expect(page.getByLabel("Nom du bassin")).toHaveValue("Piscine municipale");
  await page.getByRole("spinbutton", { name: "Lignes" }).fill("0");
  await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await page.getByRole("spinbutton", { name: "Lignes" }).fill("5");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const list = page.getByRole("list", { name: "Groupes", exact: true });
  await tab("Groupes").click();
  await list.getByRole("button", { name: /^E2E Lignes desktop/ }).click();
  for (const n of [1, 2, 3]) await lane(n, group("E2E Lignes desktop")).click();
  await list.getByRole("button", { name: /^E2E Voisin desktop/ }).click();
  await expect(group("E2E Lignes desktop")).toHaveCount(0); // one group at a time
  await lane(3, group("E2E Voisin desktop")).click();
  await expect(list.getByRole("button", { name: /^E2E Lignes desktop/ })).toContainText(
    "Lignes 1 à 3",
  );
  // One day of a demo group differs from its usual lanes.
  const demo = list.getByRole("button", { name: /^(?!E2E)/ }).first();
  await demo.click();
  const day = page.getByRole("button", { name: /^Changer ce jour · / }).first();
  const label = (await day.getAttribute("aria-label"))!.replace("Changer ce jour · ", "");
  await day.click();
  await lane(5, page.getByRole("group", { name: label, exact: true })).click();
  const preview = page.getByRole("region", { name: "Aperçu de la semaine" });
  const weekday = /(Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche)/i.exec(label)![0];
  await tab("Semaine").click();
  await preview.getByRole("button", { name: weekday, exact: false }).click();
  await expect(preview.getByText("Ligne 5", { exact: true })).toBeVisible();
  await tab("Groupes").click();
  // The same day, other lanes from a quarter of an hour after the start.
  await page
    .getByRole("button", { name: `Changer de lignes en cours de séance · ${label}`, exact: true })
    .click();
  await page.getByRole("combobox", { name: "À partir de" }).selectOption({ index: 0 });
  const later = page.getByRole("group", { name: `${label} · à partir de ` });
  await lane(4, later).click();
  await tab("Semaine").click();
  await preview.getByRole("button", { name: weekday, exact: false }).click();
  await expect(preview.getByText("Lignes 4 et 5", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Lignes d’eau enregistrées.")).toBeVisible();
  await page.reload();
  await list.getByRole("button", { name: /^E2E Lignes desktop/ }).click();
  await expect(lane(2, group("E2E Lignes desktop"))).toHaveAttribute("aria-pressed", "true");
  await demo.click();
  await expect(page.getByRole("group", { name: label, exact: true })).toBeVisible();
  await expect(lane(4, later)).toHaveAttribute("aria-pressed", "true");

  // The coach's screens read the phone's copy.
  await page.goto("/");
  await expect(card(page, "E2E Lignes").getByText("Lignes 1 à 3")).toBeVisible();

  await page.goto("/planning");
  const session = page
    .getByRole("row", { name: /^E2E Lignes desktop/ })
    .getByRole("button", { name: /00:00/ });
  await expect(session).toContainText("Lignes 1 à 3 · partagé");
  await session.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Lignes d’eau de cette séance" }).click();
  await expect(page.getByText("Ligne 3 partagée avec E2E Voisin desktop")).toBeVisible();
  await lane(3).click();
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(session).toContainText("Lignes 1 et 2");
  await expect(session).not.toContainText("partagé");
  await page.goto("/");
  await card(page, "E2E Lignes").click({ button: "right" });
  await page.getByRole("menuitem", { name: /l’appel$/ }).click();
  await expect(page.locator("header").getByText("Lignes 1 et 2")).toBeVisible();

  // One session gives a lane back before its end.
  await page.goto("/planning");
  await session.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Lignes d’eau de cette séance" }).click();
  await page.getByRole("button", { name: /^Changer de lignes en cours de séance/ }).click();
  await page.getByRole("combobox", { name: "À partir de" }).selectOption("00:15");
  await lane(2, page.getByRole("group", { name: /à partir de 00:15$/ })).click();
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(session).toContainText("Lignes 1 et 2, puis à 00:15 ligne 1");
  // The other group is offered that lane, from that time.
  const other = page
    .getByRole("row", { name: /^E2E Voisin desktop/ })
    .getByRole("button", { name: /00:00/ });
  await other.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Lignes d’eau de cette séance" }).click();
  await page.getByRole("button", { name: "Ajouter la ligne 2 à 00:15" }).click();
  await expect(page.getByRole("button", { name: /^Ajouter la ligne/ })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(other).toContainText("Ligne 3, puis à 00:15 lignes 2 et 3");
  await expect(
    page.getByRole("region", { name: "Aperçu des lignes d’eau" }).getByText("Lignes 2 et 3"),
  ).toBeVisible();
  await page.goto("/");
  await expect(
    card(page, "E2E Lignes").getByText("Lignes 1 et 2, puis à 00:15 ligne 1"),
  ).toBeVisible();

  await page.goto("/admin/lignes");
  await page.getByRole("checkbox", { name: "Utiliser les lignes d’eau" }).uncheck();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Option désactivée. Tes réglages sont gardés.")).toBeVisible();
  await page.goto("/");
  await expect(card(page, "E2E Lignes")).toBeVisible();
  await expect(page.getByText(/Lignes? \d/)).toHaveCount(0);
});
