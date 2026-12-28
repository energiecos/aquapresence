import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { DEFAULT_DATABASE_PATH, openDb } from "./db/index.js";
import { recoverAdmin } from "./services/users.js";

// Local console only. Never put credentials into arguments, environment variables or container logs.
const username = process.argv[2]?.trim();
const resetMfa = process.argv[3] === "--reset-mfa";
const path = process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;
if (
  !process.stdin.isTTY ||
  !process.stdout.isTTY ||
  !username ||
  process.argv.length !== (resetMfa ? 4 : 3)
) {
  throw new Error(
    "Depuis un terminal interactif, lancer node dist/recover-admin.js <identifiant> [--reset-mfa]",
  );
}
if (!existsSync(path)) throw new Error("Base introuvable. Vérifier DATABASE_PATH.");

const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  const confirm = await terminal.question(
    `Réinitialiser le mot de passe de ${username}${resetMfa ? ", supprimer la double authentification" : ""} et fermer toutes ses sessions ? Retapez son identifiant pour confirmer. `,
  );
  if (confirm !== username) {
    console.error("Opération annulée.");
    process.exitCode = 1;
  } else {
    const db = openDb(path);
    try {
      const temporaryPassword = await recoverAdmin(db, username, resetMfa);
      console.log("Mot de passe provisoire à changer dès la connexion");
      console.log(temporaryPassword);
    } finally {
      db.$client.close();
    }
  }
} finally {
  terminal.close();
}
