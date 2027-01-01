// Renders the PDF documents: one guide per type of account, the requirements and the general presentation.
// Real screens of the built app, on a throwaway database with fictitious people, 127.0.0.1 only.
// Run `pnpm build`, then `pnpm docs:pdf`. Pass a folder to also keep the screens there.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium, devices, type BrowserContextOptions, type Page } from "@playwright/test";
import { buildApp } from "../apps/api/src/app.js";
import { migrateDb, openDb } from "../apps/api/src/db/index.js";
import * as t from "../apps/api/src/db/schema.js";
import { DEMO_PASSWORD, seedDb } from "../apps/api/src/db/seed.js";
import { hashPassword } from "../apps/api/src/services/auth.js";
import { parseGuide, pieces, type Block } from "../apps/web/src/features/help/guide.js";
import {
  addDays,
  toParisDate,
  toParisTime,
  uuidv7,
  weekRange,
  type Delegation,
} from "../packages/shared/src/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8").replace(/^\uFEFF/, "");
const version: string = JSON.parse(read("apps/api/package.json")).version;
const dir = mkdtempSync(join(tmpdir(), "aq-docs-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = dir;

// The screens always show the end of the afternoon, whatever the time of the run.
const RealDate = Date;
const [hour, minute] = toParisTime(new Date().toISOString()).split(":").map(Number) as [
  number,
  number,
];
const shift = (17 * 60 + 40 - hour * 60 - minute) * 60_000;
globalThis.Date = class extends RealDate {
  constructor(...args: [number]) {
    super(...(args.length ? args : ([RealDate.now() + shift] as [number])));
  }
  static override now = () => RealDate.now() + shift;
} as DateConstructor;

// --- A small fictitious club ---------------------------------------------------------------------
const db = openDb(join(dir, "demo.db"));
migrateDb(db);
const iso = new Date().toISOString();
const today = toParisDate(iso);
seedDb(db, today);
const stamps = { createdAt: iso, updatedAt: iso };
const passwordHash = await hashPassword(DEMO_PASSWORD);
const staff = (username: string, displayName: string, grants: Delegation) => {
  const id = uuidv7();
  db.insert(t.users)
    .values({
      id,
      username,
      displayName,
      passwordHash,
      role: "coach",
      mustChangePassword: false,
      ...stamps,
    })
    .run();
  db.insert(t.userDelegations).values({ userId: id, grants }).run();
  return id;
};
const office = [
  staff("sportif", "Nadia Ferrand", {
    staffProfile: "sports",
    permissions: ["planning", "closures", "roster"],
  }),
  staff("secretaire", "Paul Vasseur", {
    staffProfile: "secretary",
    permissions: ["planning", "roster", "notices"],
  }),
  staff("president", "Bruno Delmas", {
    staffProfile: "president",
    permissions: [
      "planning",
      "sessions",
      "roster",
      "notices",
      "closures",
      "payroll",
      "trials",
      "club",
    ],
  }),
];
staff("tresorier", "Hélène Caron", { staffProfile: "treasurer", permissions: ["payroll"] });
for (const g of db.select().from(t.groups).all())
  db.$client
    .prepare("UPDATE groups SET coach_ids = ? WHERE id = ?")
    .run(JSON.stringify([...g.coachIds, ...office]), g.id);
const season = db.select().from(t.seasons).get()!;
const people = db.select().from(t.users).all();
const camille = people.find((u) => u.username === "camille")!;
const rates = { camille: 2200, julien: 2400, sophie: 2600, marc: 2000 };
for (const [username, cents] of Object.entries(rates))
  db.insert(t.coachRates)
    .values({
      id: uuidv7(),
      coachId: people.find((u) => u.username === username)!.id,
      startDate: season.startDate,
      endDate: season.endDate,
      startTime: "00:00",
      endTime: "23:59",
      cents,
    })
    .run();
// Two roll calls at the same time, open now, for the coach of the screens.
const quarter = (offset: number) => {
  const [h, m] = toParisTime(iso).split(":").map(Number) as [number, number];
  const at = Math.min(Math.max(Math.floor((h * 60 + m) / 15) * 15 + offset, 0), 23 * 60 + 45);
  return `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
};
for (const name of ["Débutants A", "Adultes loisir"]) {
  const group = db
    .select()
    .from(t.groups)
    .all()
    .find((g) => g.name === name)!;
  db.insert(t.sessions)
    .values({
      id: uuidv7(),
      groupId: group.id,
      seasonId: season.id,
      date: today,
      startTime: quarter(0),
      endTime: quarter(60),
      location: "Piscine municipale",
      coachId: camille.id,
      status: "planned",
      createdBy: camille.id,
      ...stamps,
    })
    .run();
  db.$client
    .prepare("UPDATE swimmers SET emergency = ? WHERE group_id = ?")
    .run(JSON.stringify({ name: "Anne, mère", phone: "0600000000" }), group.id);
}
const nextMonday = addDays(weekRange(today).from, 7);
db.insert(t.closures)
  .values([
    {
      id: uuidv7(),
      startDate: nextMonday,
      endDate: addDays(nextMonday, 4),
      startTime: "00:00",
      endTime: "24:00",
      reason: "Vidange annuelle",
      location: "Piscine municipale",
    },
    {
      id: uuidv7(),
      startDate: addDays(nextMonday, 16),
      endDate: addDays(nextMonday, 16),
      startTime: "17:00",
      endTime: "18:00",
      reason: "Réunion de sécurité",
      location: "Petit bassin",
    },
  ])
  .run();
db.insert(t.notices)
  .values({
    id: uuidv7(),
    revision: uuidv7(),
    title: "Piscine fermée la semaine prochaine",
    message:
      "Vidange annuelle du lundi au vendredi. Les cours reprennent le lundi suivant aux horaires habituels.",
    audience: "all",
    level: "important",
    starts: today + "T00:00",
    ends: addDays(nextMonday, 5) + "T00:00",
    enabled: true,
  })
  .run();

// --- Screens -------------------------------------------------------------------------------------
const server = buildApp(db, join(root, "apps/web/dist"));
await server.listen({ host: "127.0.0.1", port: 0 });
const baseURL = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
const browser = await chromium.launch({
  args: ["--lang=fr-FR"],
  env: { ...process.env, LANGUAGE: "fr" },
});
const screens = new Map<string, string>();
const keep = process.argv[2];
if (keep) mkdirSync(keep, { recursive: true });
const phone: BrowserContextOptions = {
  ...devices["Pixel 7"],
  viewport: { width: 390, height: 800 },
  deviceScaleFactor: 2,
};
const desktop: BrowserContextOptions = {
  viewport: { width: 1280, height: 890 },
  deviceScaleFactor: 2,
};

async function shoot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  const png = await page.screenshot();
  if (keep) writeFileSync(join(keep, name + ".png"), png);
  screens.set(name, "data:image/png;base64," + png.toString("base64"));
}
/** The current notice comes back at every opening. */
async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "J’ai lu" }).click();
}
async function as(
  username: string,
  options: BrowserContextOptions,
  steps: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext({
    ...options,
    baseURL,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    colorScheme: "light",
  });
  await context.clock.install({ time: Date.now() });
  const login = await context.request.post("/api/auth/login", {
    headers: { "X-Requested-With": "docs" },
    data: { username, password: DEMO_PASSWORD },
  });
  if (!login.ok()) throw new Error(`Login ${username}: ${login.status()}`);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await visit(page, "/");
  await page.getByText("Synchronisé").first().waitFor();
  await steps(page);
  await context.close();
}

await as("camille", phone, async (page) => {
  await shoot(page, "phone-today");
  await visit(page, "/planning");
  await shoot(page, "phone-planning");
  await visit(page, "/remplacements");
  await shoot(page, "phone-replace");
  await visit(page, "/aide");
  await shoot(page, "phone-help");
  await visit(page, "/");
  await page
    .getByRole("group", { name: "Débutants A" })
    .getByRole("link", { name: /Faire l.appel/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Tous présents" }).click();
  await page
    .getByRole("button", { name: /: présent/i })
    .nth(9)
    .waitFor();
  await page
    .getByRole("button", { name: /Touche pour changer/ })
    .nth(2)
    .click();
  await shoot(page, "phone-call");
});
await as("admin", desktop, async (page) => {
  for (const [name, url] of [
    ["dashboard", "/"],
    ["planning", "/planning"],
    ["accounts", "/admin/entraineurs"],
    ["history", "/historique"],
  ] as const) {
    await visit(page, url);
    await shoot(page, name);
  }
});
for (const [who, name, url] of [
  ["tresorier", "payroll", "/admin/tresorerie"],
  ["president", "president", "/"],
  ["sportif", "closures", "/admin/fermetures"],
  ["secretaire", "notices", "/admin/alertes"],
] as const)
  await as(who, desktop, async (page) => {
    await visit(page, url);
    await shoot(page, name);
  });

// --- PDF -----------------------------------------------------------------------------------------
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const rich = (s: string) =>
  pieces(s)
    .map((p, i) => (i % 2 ? `<strong>${escape(p)}</strong>` : escape(p)))
    .join("");
const html = (b: Block) =>
  b.type === "heading"
    ? `<h3>${escape(b.text)}</h3>`
    : b.type === "text"
      ? `<p>${rich(b.text)}</p>`
      : `<${b.ordered ? "ol" : "ul"}>${b.items.map((i) => `<li>${rich(i)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
const css = read("scripts/docs.css");
const document = (title: string, body: string) =>
  `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${escape(title)}</title><style>${css}</style>${body}</html>`;

const printer = await (await browser.newContext()).newPage();
async function print(name: string, page: string, options: Parameters<Page["pdf"]>[0]) {
  await printer.setContent(page, { waitUntil: "load" });
  await printer.evaluate(() => globalThis.document.fonts.ready.then(() => true));
  await printer.pdf({
    path: join(root, "docs", name + ".pdf"),
    printBackground: true,
    tagged: true,
    outline: true,
    ...options,
  });
  console.log(name + ".pdf");
}

const common = read("apps/web/src/features/help/guides/commun.md");
async function guide(name: string, sources: string[], intro: string, screen?: string) {
  const parts = sources.map(parseGuide);
  const id = (part: number, chapter: number) => `c${part}-${chapter}`;
  const title = parts[0]!.title;
  const cover = `<header class="cover"><p class="brand">AquaPresence</p><h1>${escape(title)}</h1><p class="intro">${escape(intro)}</p>${
    screen ? `<img class="${screen.split("-")[0]}" src="${screens.get(screen)}" alt="">` : ""
  }</header>`;
  const toc = `<nav class="toc"><h2>Sommaire</h2>${parts
    .map(
      (p, i) =>
        (parts.length > 1 ? `<h3>${escape(p.title)}</h3>` : "") +
        `<ol>${p.chapters.map((c, j) => `<li><a href="#${id(i, j)}">${escape(c.title)}</a></li>`).join("")}</ol>`,
    )
    .join("")}</nav>`;
  const body = parts
    .map(
      (p, i) =>
        (i ? `<h1 class="part">${escape(p.title)}</h1>` : "") +
        p.chapters
          .map(
            (c, j) =>
              `<section id="${id(i, j)}"><h2>${escape(c.title)}</h2>${c.blocks.map(html).join("")}</section>`,
          )
          .join(""),
    )
    .join("");
  const small = "font:8px Segoe UI,Arial;color:#51667b;width:100%;padding:0 18mm;display:flex";
  await print(name, document(title, cover + toc + `<main>${body}</main>`), {
    format: "A4",
    margin: { top: "18mm", bottom: "18mm", left: "18mm", right: "18mm" },
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="${small};justify-content:space-between"><span>${escape(title)} · version ${version}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  });
}
for (const [name, file, intro, screen] of [
  [
    "GUIDE-COACH",
    "entraineur",
    "Faire l’appel, préparer ses séances, organiser un remplacement et déclarer ses heures.",
    "phone-call",
  ],
  [
    "GUIDE-RESPONSABLE-SPORTIF",
    "responsable-sportif",
    "Suivre le planning, enregistrer les fermetures et exporter les effectifs.",
    "closures",
  ],
  [
    "GUIDE-SECRETAIRE",
    "secretaire",
    "Publier les annonces, consulter le planning et exporter les listes.",
    "notices",
  ],
  [
    "GUIDE-TRESORIER",
    "tresorier",
    "Définir les tarifs, suivre les heures et valider les relevés mensuels.",
    "payroll",
  ],
  [
    "GUIDE-PRESIDENT",
    "president",
    "Suivre l’activité du club, le planning, les fermetures et le budget.",
    "president",
  ],
  [
    "GUIDE-ADMIN",
    "administrateur",
    "Installer le club dans l’application et la faire vivre toute la saison.",
    "dashboard",
  ],
] as const)
  await guide(name, [read(`apps/web/src/features/help/guides/${file}.md`), common], intro, screen);
await guide(
  "CAHIER-DES-CHARGES",
  [read("docs/CAHIER-DES-CHARGES.md")],
  "Le service attendu par le club, ses règles de gestion et ses critères de recette.",
);

await print(
  "FEUILLE-ESSAI",
  read("scripts/feuille-essai.html").replaceAll("{{version}}", version),
  { format: "A4", margin: { top: "13mm", bottom: "11mm", left: "14mm", right: "14mm" } },
);

const slides = read("scripts/presentation.html")
  .replaceAll("{{version}}", version)
  .replace(/\{\{screen:([\w-]+)\}\}/g, (_, name: string) => {
    const image = screens.get(name);
    if (!image) throw new Error("Unknown screen " + name);
    return image;
  });
await print("PRESENTATION", slides, { width: "13.333in", height: "7.5in" });

await browser.close();
await server.close();
db.$client.close();
rmSync(dir, { recursive: true, force: true });
