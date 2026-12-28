import { chmodSync, mkdirSync, statSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** What services need: satisfied by the db and by a transaction handle alike. */
export type DbLike = Pick<Db, "select" | "insert" | "update" | "delete">;

export const DEFAULT_DATABASE_PATH = "./data/aquapresence.db";

/** Opens (and creates) the SQLite file; ":memory:" for tests. */
export function openDb(path = process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH): Db {
  if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = new Database(path);
  if (
    path !== ":memory:" &&
    process.platform !== "win32" &&
    process.env.NODE_ENV === "production"
  ) {
    for (const file of [path, path + "-wal", path + "-shm"]) {
      if (!existsSync(file)) continue;
      if (statSync(file).uid === process.getuid?.()) chmodSync(file, 0o600);
      else
        console.warn("Propriétaire SQLite différent du processus. Vérifier les droits du volume.");
    }
  }
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("secure_delete = ON");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

/** Wrong owner on the mounted folder is the usual cause of a first start that fails. */
export function volumeError(error: unknown): unknown {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (!/^(EACCES|EPERM|EROFS|SQLITE_CANTOPEN|SQLITE_READONLY)/.test(code)) return error;
  const owner = process.getuid ? `${process.getuid()}:${process.getgid!()}` : "du service";
  return new Error(
    `Dossier de données inaccessible (${code}). L’utilisateur ${owner} doit pouvoir écrire dans data/ et dans la base. Corriger les droits du dossier, puis redémarrer.`,
  );
}

export function migrateDb(db: Db): void {
  migrate(db, { migrationsFolder: fileURLToPath(new URL("./migrations", import.meta.url)) });
}
