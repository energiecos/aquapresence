import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("alerte sans donnée personnelle et ouverture limitée à l’application", async () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn(),
    focus = vi.fn(),
    close = vi.fn();
  const matchAll = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValue([{ url: "https://club.test/profil", focus }]);
  runInNewContext(readFileSync(new URL("../../../public/push.js", import.meta.url), "utf8"), {
    URL,
    self: {
      location: { origin: "https://club.test" },
      registration: { showNotification },
      clients: { matchAll, openWindow },
      addEventListener: (name: string, handler: (event: unknown) => void) =>
        handlers.set(name, handler),
    },
  });
  const event = (type: string) =>
    new Promise<void>((resolve) =>
      handlers.get(type)!({
        data: "nom confidentiel",
        notification: { tag: "aq-alerts", close },
        waitUntil: resolve,
      }),
    );
  await event("push");
  expect(showNotification).toHaveBeenCalledWith("AquaPresence", {
    body: "Ouvrez l’application pour consulter vos alertes.",
    tag: "aq-alerts",
  });
  await event("notificationclick");
  await event("notificationclick");
  expect(close).toHaveBeenCalledTimes(2);
  expect(openWindow).toHaveBeenCalledWith("/");
  expect(openWindow).toHaveBeenCalledOnce();
  expect(focus).toHaveBeenCalledOnce();
});
