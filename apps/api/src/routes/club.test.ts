import { defaultClub } from "@aquapresence/shared";
import { expect, it } from "vitest";
import { adminWorld, get, post } from "../test-utils.js";
import { buildApp } from "../app.js";

it("saves public identity for the installed app and rejects unauthorized, invalid or stale writes", async () => {
  const { app, db, adminCookie, coachCookie } = await adminWorld();
  const path = "/api/admin/club";
  expect((await post(app, path, defaultClub)).statusCode).toBe(401);
  expect((await post(app, path, defaultClub, coachCookie)).statusCode).toBe(403);
  for (const favicon of [
    "data:image/svg+xml;base64,AAAA",
    "data:image/png;base64,iVBORw0KGgoAAAA=",
  ]) {
    expect((await post(app, path, { ...defaultClub, favicon }, adminCookie)).statusCode).toBe(400);
  }
  const name = "Nautique & Sport";
  const res = await post(app, path, { ...defaultClub, name }, adminCookie);
  expect(res.statusCode).toBe(200);
  expect((await post(app, path, defaultClub, adminCookie)).statusCode).toBe(409);
  const restarted = buildApp(db);
  expect((await get(restarted, "/club/identity")).json()).toEqual({
    ...defaultClub,
    name,
    revision: res.json().revision,
  });
  expect((await get(restarted, "/club/identity?revision=" + res.json().revision)).statusCode).toBe(
    204,
  );
  const manifest = await get(restarted, "/manifest.webmanifest");
  expect(manifest.headers["content-type"]).toContain("application/manifest+json");
  expect(manifest.json()).toMatchObject({ name, start_url: "/", id: "/" });
});
