// Never display the payload, a name, a link or club details on a locked screen.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("AquaPresence", {
      body: "Ouvrez l’application pour consulter vos alertes.",
      tag: "aq-alerts",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  if (event.notification.tag !== "aq-alerts") return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const app = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (app) await app.focus();
      else await self.clients.openWindow("/");
    })(),
  );
});
