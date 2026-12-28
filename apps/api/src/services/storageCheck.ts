import { constants } from "node:fs";
import { access, lstat, statfs } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_DATABASE_PATH } from "../db/index.js";
import { dataDir } from "./archive.js";
import { assertDestination, backupDestinations, settings } from "./backupPolicy.js";

type Check = { level: "OK" | "INFO" | "ERREUR"; message: string };
const { R_OK, W_OK, X_OK } = constants;

// No database connection, migrations, secret reads, network requests or write probes.
// Labels are fixed. OS exceptions can contain private paths, so never print them.
export async function checkStorage(upgrade = false): Promise<Check[]> {
  const checks: Check[] = [];
  const info = (message: string) => checks.push({ level: "INFO", message });
  const fail = (message: string) => checks.push({ level: "ERREUR", message });
  const root = dataDir();
  const database = resolve(process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH);
  const inspect = async (path: string, label: string, mode: number, optional = false) => {
    try {
      const st = await lstat(path);
      if (mode & X_OK ? !st.isDirectory() : !st.isFile()) {
        fail(label + " · type inattendu ou lien symbolique.");
        return;
      }
      await access(path, mode);
      checks.push({ level: "OK", message: label });
      return st;
    } catch (e) {
      if (optional && (e as NodeJS.ErrnoException).code === "ENOENT") return;
      fail(label + " · vérifier le montage et les droits de cet utilisateur.");
    }
  };
  const uid = process.getuid?.(),
    gid = process.getgid?.();
  if (uid !== undefined) info("Utilisateur du processus " + uid + " / groupe " + gid);
  if (uid === 0) fail("Relancer avec le compte non privilégié de l’application.");
  const directory = R_OK | W_OK | X_OK;
  const volume = await inspect(root, "Volume de données en lecture et écriture", directory);
  if (volume) {
    try {
      const stat = await statfs(root);
      const bytes = stat.bavail * stat.bsize;
      info("Espace disponible sur le volume · " + (bytes / 2 ** 30).toFixed(2) + " Gio");
      if (bytes < 2 ** 30 || stat.bavail < stat.blocks * 0.1)
        info("Espace faible. Vérifier la capacité avant une sauvegarde.");
    } catch {
      info("Espace disponible inconnu.");
    }
    for (const [name, label] of [
      ["archives", "Archives"],
      ["backups", "Sauvegardes locales"],
    ] as const)
      await inspect(join(root, name), label, directory, true);
  }
  if (dirname(database) !== root) await inspect(dirname(database), "Dossier de la base", directory);
  const file = await inspect(database, "Fichier SQLite", R_OK | W_OK, true);
  for (const suffix of ["-wal", "-shm"])
    await inspect(database + suffix, "Fichier associé SQLite " + suffix, R_OK | W_OK, true);
  const initial = process.env.ADMIN_INITIAL_PASSWORD_FILE;
  if (!file?.size) {
    info(
      "Aucune base non vide accessible. Pour une mise à jour, vérifier le volume avant de démarrer.",
    );
    if (upgrade)
      fail(
        "Mise à jour interrompue au contrôle. Retrouver la base existante avant de lancer le serveur.",
      );
    else if (!initial) fail("Première installation · définir ADMIN_INITIAL_PASSWORD_FILE.");
    else {
      const secret = await inspect(initial, "Fichier du mot de passe initial", R_OK);
      if (secret?.size === 0) fail("Fichier du mot de passe initial vide.");
    }
  } else if (initial) info("Après initialisation du compte, retirer le montage du secret initial.");
  const external = process.env.MFA_KEY_FILE;
  const key = await inspect(
    external || join(root, "mfa.key"),
    "Fichier de clé MFA",
    R_OK,
    !external,
  );
  if (key?.size === 0) fail("Fichier de clé MFA vide.");
  if (!external && !key && file?.size)
    info("Si le second facteur est déjà protégé, retrouver la clé MFA d’origine avant démarrage.");
  const backupKeyFile = process.env.BACKUP_KEY_FILE;
  if (backupKeyFile) {
    const file = await inspect(backupKeyFile, "Clé de chiffrement des copies externes", R_OK);
    if (file?.size === 0) fail("Clé de chiffrement des copies externes vide.");
  }
  try {
    const config = settings(root);
    if (!backupKeyFile && config.policy.targets.length)
      info("Copies externes non chiffrées. Définir BACKUP_KEY_FILE.");
    if (config.configurationError) fail("Configuration BACKUP_TARGETS invalide.");
    const { paths } = backupDestinations(root);
    for (const id of config.policy.targets) {
      const dir = paths.get(id);
      try {
        if (!dir) throw Error();
        await assertDestination(dir, root);
        await inspect(dir, "Destination active " + id, directory);
      } catch {
        fail("Destination active " + id + " · vérifier le montage.");
      }
    }
  } catch {
    fail("Paramètres ou état des sauvegardes illisibles.");
  }
  return checks;
}
