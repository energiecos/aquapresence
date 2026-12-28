// Renders public/icons/icon.svg to PNG with headless Edge/Chrome (no image dependency). Run: node scripts/make-icons.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const browser =
  process.env.BROWSER_PATH ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const svg = readFileSync("public/icons/icon.svg", "utf8");
const dir = mkdtempSync(join(tmpdir(), "icons-"));
const targets = [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["icon-maskable-512.png", 512],
  ["apple-touch-icon.png", 180],
];
for (const [name, size] of targets) {
  const page = join(dir, `${size}.html`);
  writeFileSync(
    page,
    `<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  execFileSync(browser, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    `--window-size=${size},${size}`,
    `--screenshot=${resolve("public/icons", name)}`,
    `file:///${page.replaceAll("\\", "/")}`,
  ]);
}
