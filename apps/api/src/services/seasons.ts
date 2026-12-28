// Season statuses: planned → active → closed. Closing (archives) is L6; here: list, create, activate.
import { uuidv7, type CreateSeasonInput } from "@aquapresence/shared";
import { and, eq, gte, lte } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { seasons } from "../db/schema.js";
import { AppError } from "../errors.js";
import { reconcileClosures } from "./calendar.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";

export const listSeasons = (db: Db) => db.select().from(seasons).orderBy(seasons.startDate).all();

const activeSeason = (db: Db) =>
  db.select().from(seasons).where(eq(seasons.status, "active")).get();

/** Created active when none is (first season), planned otherwise. Date ranges never overlap: a date maps to one season. */
export function createSeason(db: Db, admin: AuthUser, input: CreateSeasonInput) {
  const clash = db
    .select({ id: seasons.id })
    .from(seasons)
    .where(and(lte(seasons.startDate, input.endDate), gte(seasons.endDate, input.startDate)))
    .get();
  if (clash) throw new AppError("CONFLICT", "Cette période chevauche une autre saison.");
  if (db.select({ id: seasons.id }).from(seasons).where(eq(seasons.label, input.label)).get()) {
    throw new AppError("CONFLICT", "Une saison porte déjà ce nom.");
  }
  return db.transaction((tx) => {
    const season = tx
      .insert(seasons)
      .values({ id: uuidv7(), ...input, status: activeSeason(db) ? "planned" : "active" })
      .returning()
      .get();
    audit(tx, admin.id, "season.create", "season", season.id, input);
    return season;
  });
}

export function reopenSeason(
  db: Db,
  admin: AuthUser,
  id: string,
  input: { activeId: string | null; reason: string; closedAt: string | null },
) {
  return db.transaction((tx) => {
    const season = tx.select().from(seasons).where(eq(seasons.id, id)).get();
    if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
    const active = activeSeason(db);
    if (
      season.status !== "closed" ||
      season.closedAt !== input.closedAt ||
      (active?.id ?? null) !== input.activeId
    )
      throw new AppError(
        "CONFLICT",
        "Les saisons ont changé. Actualise la page avant de réessayer.",
      );
    if (active)
      tx.update(seasons).set({ status: "planned" }).where(eq(seasons.id, active.id)).run();
    const updated = tx
      .update(seasons)
      .set({ status: "active", closedAt: null })
      .where(eq(seasons.id, id))
      .returning()
      .get()!;
    reconcileClosures(tx, admin.id);
    audit(tx, admin.id, "season.reopen", "season", id, {
      label: season.label,
      previousActiveLabel: active?.label,
      ...input,
    });
    return updated;
  });
}

/** Only one active season at a time. */
export function activateSeason(db: Db, admin: AuthUser, id: string) {
  const season = db.select().from(seasons).where(eq(seasons.id, id)).get();
  if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
  if (season.status === "closed") throw new AppError("SEASON_CLOSED");
  if (season.status === "active") return season;
  if (activeSeason(db)) {
    throw new AppError("CONFLICT", "Une saison est déjà active : clôture-la d'abord.");
  }
  return db.transaction((tx) => {
    const updated = tx
      .update(seasons)
      .set({ status: "active" })
      .where(eq(seasons.id, id))
      .returning()
      .get()!;
    audit(tx, admin.id, "season.activate", "season", id);
    return updated;
  });
}
