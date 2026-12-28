import { migrateDb, openDb } from "./index.js";

migrateDb(openDb());
console.log("Migrations applied.");
