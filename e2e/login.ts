// Signs the two demo coaches, the president and the admin in once (login is rate-limited to 5/min) and keeps their cookies.
import { request } from "@playwright/test";

export const AUTH = (who: string) => `e2e/.auth/${who}.json`;

export default async function globalSetup() {
  for (const username of ["camille", "julien", "admin", "president"]) {
    const ctx = await request.newContext({
      baseURL: "http://127.0.0.1:3196",
      extraHTTPHeaders: { "X-Requested-With": "e2e" },
    });
    const res = await ctx.post("/api/auth/login", {
      data: { username, password: "demo-aquapresence" },
    });
    if (!res.ok()) throw new Error(`Login ${username}: ${res.status()}`);
    await ctx.storageState({ path: AUTH(username) });
    await ctx.dispose();
  }
}
