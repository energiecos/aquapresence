// Optional scheduled job. The operator configures the public URL and calls this from DSM.
import { get } from "node:https";
import type { TLSSocket } from "node:tls";
import { statfsSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./services/archive.js";
import { settings } from "./services/backupPolicy.js";
import { deviceOrigin } from "./services/push.js";
import { verifyRecovery } from "./services/recovery.js";

function warn(message: string) {
  console.error(message);
  process.exitCode = 1;
}
const root = dataDir();
const origin = deviceOrigin();
if (!origin || origin.protocol !== "https:") warn("Configurer APP_ORIGIN pour le contrôle HTTPS.");
else
  await new Promise<void>((resolve) => {
    const req = get(new URL("/api/health", origin), { timeout: 10000 }, (res) => {
      const cert = (res.socket as TLSSocket).getPeerCertificate();
      if (!(Date.parse(cert.valid_to) > Date.now() + 14 * 86400000))
        warn("Certificat à vérifier sous 14 jours.");
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (body.length < 2048) body += chunk;
      });
      res.on("end", () => {
        try {
          if (res.statusCode !== 200 || JSON.parse(body).status !== "ok") throw Error();
        } catch {
          warn("Réponse de santé invalide.");
        }
        resolve();
      });
      res.on("error", () => {
        warn("Lecture HTTPS incomplète.");
        resolve();
      });
    });
    req.on("timeout", () => req.destroy(new Error()));
    req.on("error", () => {
      warn("Service HTTPS ou certificat indisponible.");
      resolve();
    });
  });
const disk = statfsSync(root);
if (disk.bavail * disk.bsize < 1024 ** 3 || disk.bavail < disk.blocks * 0.1)
  warn("Espace disque à contrôler.");
const b = settings();
if (b.configurationError) warn("Configuration de sauvegarde invalide.");
if (b.encryption === "error") warn("Clé de chiffrement des copies externes invalide.");
if (b.encryption === "off" && b.policy.targets.length)
  console.log("Copies externes non chiffrées. Définir BACKUP_KEY_FILE.");
for (const d of b.destinations) {
  if (d.id !== "local" && !b.policy.targets.includes(d.id)) continue;
  if (!d.available || d.status?.error || d.overdue)
    warn("Sauvegarde en retard ou en erreur sur " + d.id);
  else if (d.id === "local" && d.status?.automatic) {
    try {
      const key = d.status.automatic;
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(key)) throw Error();
      const last =
        key.slice(0, 10) +
        (["6h", "12h"].includes(b.policy.frequency) ? "_" + key.slice(11).replace(":", "-") : "");
      await verifyRecovery(join(root, "backups", "complet_" + last));
    } catch {
      warn("Dernière copie locale absente ou invalide.");
    }
  }
}
if (!b.policy.targets.length)
  console.log("Aucune cible supplémentaire gérée par l’application. Contrôler la copie externe.");
if (existsSync(join(root, "backups"))) {
  const retained = readdirSync(join(root, "backups")).filter((n) =>
    /^(complet_avant_restauration_|complet_manuel_|manuel_)/.test(n),
  ).length;
  console.log("Copies manuelles ou de sécurité à inventorier", retained);
}
if (!process.exitCode) console.log("Contrôles réussis.");
