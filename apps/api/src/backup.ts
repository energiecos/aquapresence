import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDb, DEFAULT_DATABASE_PATH } from "./db/index.js";
import { dataDir } from "./services/archive.js";
import { snapshot } from "./services/backup.js";
import { createRecovery, restoreRecovery, verifyRecovery } from "./services/recovery.js";

process.umask(0o077);
const [action, folder, dest, ...extras] = process.argv.slice(2);
if (action === "--verify" && folder && !dest) {
  const result = await verifyRecovery(folder);
  console.log(
    "Sauvegarde vérifiée",
    result.version,
    result.files.length,
    "fichier(s)",
    result.encrypted ? "chiffrés" : "non chiffrés",
  );
} else if (action === "--restore" && folder && dest && !extras.length) {
  const { version } = await restoreRecovery(folder, dest);
  console.log("Données restaurées", version, dest);
} else if (!action) {
  if (!existsSync(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH))
    throw new Error("Base introuvable.");
  const folder = join(dataDir(), "backups");
  mkdirSync(folder, { recursive: true });
  const name = "manuel_" + new Date().toISOString().replaceAll(":", "-");
  const path = join(folder, name + ".db");
  const db = openDb();
  try {
    snapshot(db, path);
  } finally {
    db.$client.close();
  }
  console.log("Sauvegarde vérifiée", path);
  const recovery = join(folder, "complet_" + name);
  await createRecovery(path, join(dataDir(), "archives"), recovery);
  console.log("Sauvegarde complète vérifiée", recovery);
} else {
  throw new Error(
    "Utilisation : node dist/backup.js [--verify DOSSIER | --restore DOSSIER NOUVEAU_DOSSIER]",
  );
}
