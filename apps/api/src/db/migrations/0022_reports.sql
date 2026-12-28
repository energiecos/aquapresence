CREATE TABLE report_budgets (season_id TEXT PRIMARY KEY NOT NULL REFERENCES seasons(id) ON DELETE CASCADE, cents INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE report_settings (id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE report_jobs (id TEXT PRIMARY KEY NOT NULL, season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE, period TEXT NOT NULL, attempt TEXT NOT NULL, generated TEXT, pdf TEXT, error TEXT);

