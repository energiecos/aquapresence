import { checkStorage } from "./services/storageCheck.js";

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--upgrade")) {
    console.error("Usage · node dist/check-storage.js [--upgrade]");
    process.exitCode = 2;
  } else
    for (const { level, message } of await checkStorage(args.includes("--upgrade"))) {
      console.log("[" + level + "] " + message);
      if (level === "ERREUR") process.exitCode = 1;
    }
  console.log(
    "Contrôle sans écriture. Les droits déclarés ne garantissent pas une écriture réelle.",
  );
} catch {
  console.error("Diagnostic incomplet. Vérifier les montages et les permissions du conteneur.");
  process.exitCode = 1;
}
