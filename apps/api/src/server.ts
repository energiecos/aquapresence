import { protectFactors } from "./services/mfa.js";
import { deviceOrigin, startPush } from "./services/push.js";
import { startReportSchedule } from "./services/seasonReports.js";
import { buildApp } from "./app.js";
import { migrateDb, openDb, volumeError, type Db } from "./db/index.js";
import { initializeAccounts } from "./services/auth.js";
import { startBackups } from "./services/backup.js";

process.umask(0o077);
if (process.env.WEB_DIR && process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test")
  throw new Error("Définir NODE_ENV=production pour servir la version compilée.");
if (process.env.NODE_ENV === "production" && !process.env.MFA_KEY_FILE)
  console.warn(
    "MFA_KEY_FILE absent : la clé MFA est conservée dans le volume des données. Une copie brute du volume suffit alors à lire les seconds facteurs. Monter la clé hors de /data (voir DEPLOIEMENT.md).",
  );
// INFRA2-7: a mistyped APP_ORIGIN silently disabled the device lock and remote alerts.
if (process.env.APP_ORIGIN && !deviceOrigin())
  console.warn(
    "APP_ORIGIN ignoré : indiquer l’adresse HTTPS exacte du site, sans chemin ni barre finale (exemple https://presence.mon-club.fr). Verrou d’appareil et notifications à distance désactivés.",
  );
let db: Db;
try {
  db = openDb();
  migrateDb(db);
} catch (error) {
  throw volumeError(error);
}
protectFactors(db);

await initializeAccounts(db);

startBackups(db);
const stopPush = startPush(db);
const stopReports = startReportSchedule(db);

const server = buildApp(db, process.env.WEB_DIR);
await server.listen({
  port: Number(process.env.PORT ?? 3000),
  host: process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1",
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await stopPush();
  await stopReports();
  await server.close();
  db.$client.close();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
