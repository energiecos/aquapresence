import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";
import { DEVICES } from "./e2e/helpers";

// Chromium stands in for WebKit on the iPhone profile: same viewport / touch / user agent.
// Closing the season makes the whole database read-only: that spec runs once, after both devices.
const DESKTOP = "desktop.spec.ts";
const CLOSE = "season-close.spec.ts";
const DATABASE_PATH = resolve("e2e/.data/e2e.db");
const API = "pnpm --filter api exec tsx";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  globalSetup: "./e2e/login.ts",
  workers: 1, // the tests share one database
  retries: 0,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3196", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 940 } }, testMatch: DESKTOP },
    { name: "iphone-14", use: DEVICES["iphone-14"], testIgnore: [CLOSE, DESKTOP] },
    { name: "pixel-7", use: DEVICES["pixel-7"], testIgnore: [CLOSE, DESKTOP] },
    {
      name: "season-close",
      use: DEVICES["iphone-14"],
      testMatch: CLOSE,
      dependencies: ["iphone-14", "pixel-7", "desktop"],
    },
  ],
  webServer: [
    {
      command: `pnpm --filter web build && ${API} ../../e2e/seed.ts && ${API} src/server.ts`,
      url: "http://127.0.0.1:3196/api/health",
      env: {
        DATABASE_PATH,
        DATA_DIR: resolve("e2e/.data"),
        PORT: "3196",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3196",
        WEB_PUSH_ENABLED: "false",
        WEB_DIR: resolve("apps/web/dist"),
      },
      reuseExistingServer: false,
    },
  ],
});
