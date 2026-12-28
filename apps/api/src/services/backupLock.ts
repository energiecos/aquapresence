import type { Db } from "../db/index.js";
import { AppError } from "../errors.js";

const running = new WeakSet<Db>();
export const backupInProgress = (db: Db) => running.has(db);
export async function withBackupLock<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  if (running.has(db))
    throw new AppError(
      "CONFLICT",
      "Une sauvegarde ou restauration est en cours. Réessaie dans quelques instants.",
    );
  running.add(db);
  try {
    return await fn();
  } finally {
    running.delete(db);
  }
}
