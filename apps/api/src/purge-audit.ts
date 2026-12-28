import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { uuidv7, dateSchema, parisToUtcIso } from "@aquapresence/shared";
import Database from "better-sqlite3";
import { DEFAULT_DATABASE_PATH } from "./db/index.js";

export function parsePurgeArgs(args: string[]) {
  const dryRun = args.includes("--dry-run");
  const flags = args.filter((a) => a !== "--dry-run");
  if (flags.length === 1 && flags[0] === "--all") return { dryRun, before: null };
  if (flags.length === 2 && flags[0] === "--before" && dateSchema.safeParse(flags[1]).success)
    return { dryRun, before: parisToUtcIso(flags[1]!) };
  throw new Error("Usage : node dist/purge-audit.js (--before AAAA-MM-JJ | --all) [--dry-run]");
}

// Freeze the selection without holding a write lock while the operator reads the prompt.
export function preview(db: Database.Database, before: string | null) {
  db.exec("PRAGMA temp_store = MEMORY");
  db.prepare(
    "CREATE TEMP TABLE purge_ids AS SELECT id FROM audit_log WHERE ? IS NULL OR created_at < ?",
  ).run(before, before);
  const count = db.prepare("SELECT count(*) FROM purge_ids").pluck().get() as number;
  return {
    count,
    confirm: (answer: string) => {
      if (!count || answer !== "PURGER " + count) return false;
      return db
        .transaction(() => {
          const result = db
            .prepare("DELETE FROM audit_log WHERE id IN (SELECT id FROM purge_ids)")
            .run();
          if (result.changes !== count)
            throw new Error("Journal modifié. Purge annulée, relancez le script.");
          db.prepare(
            "INSERT INTO maintenance_log(id,created_at,operator,action,count,cutoff) VALUES(?,?,?,'audit.purge',?,?)",
          ).run(
            uuidv7(),
            new Date().toISOString(),
            (process.env.AUDIT_OPERATOR || "console").slice(0, 80),
            count,
            before,
          );
          return true;
        })
        .immediate();
    },
  };
}

async function main() {
  const { dryRun, before } = parsePurgeArgs(process.argv.slice(2));
  if (!dryRun && before === null && process.env.ALLOW_FULL_AUDIT_PURGE !== "true")
    throw new Error(
      "Purge complète bloquée. Définir ALLOW_FULL_AUDIT_PURGE=true pour cette commande.",
    );
  if (!dryRun && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw new Error("Terminal interactif requis pour supprimer des entrées.");
  const db = new Database(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH, {
    fileMustExist: true,
    readonly: dryRun,
  });
  try {
    const plan = preview(db, before);
    console.log(
      "Journal d’audit",
      before ? "avant " + before + " (UTC)" : "complet",
      plan.count,
      "entrée(s).",
    );
    if (!plan.count || dryRun) return;
    const tty = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = await tty.question(
        "Suppression irréversible. Tapez PURGER " + plan.count + " pour confirmer : ",
      );
      if (plan.confirm(answer))
        console.log(new Date().toISOString(), plan.count, "entrée(s) supprimée(s).");
      else {
        console.error("Purge annulée.");
        process.exitCode = 1;
      }
    } finally {
      tty.close();
    }
  } finally {
    db.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
