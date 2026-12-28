import { getTableColumns, getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { memDb } from "../test-utils.js";
import * as schema from "./schema.js";

const folder = new URL("./migrations/meta/", import.meta.url);

it("schema.ts and the migrations describe the same columns", () => {
  const db = memDb();
  for (const table of Object.values(schema)) {
    if (!is(table, SQLiteTable)) continue;
    const name = getTableName(table);
    const real = db.$client.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(name);
    expect(
      Object.values(getTableColumns(table))
        .map((c) => c.name)
        .sort(),
      name,
    ).toEqual(real.sort());
  }
});

it("the last migration has its snapshot, without which db:generate writes a wrong migration", () => {
  const { entries } = JSON.parse(readFileSync(new URL("_journal.json", folder), "utf8"));
  expect(readdirSync(folder)).toContain(
    String(entries.at(-1).idx).padStart(4, "0") + "_snapshot.json",
  );
});
