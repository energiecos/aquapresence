CREATE TABLE plan_scenarios (
 id TEXT PRIMARY KEY NOT NULL, season_id TEXT NOT NULL REFERENCES seasons(id),
 name TEXT NOT NULL, revision INTEGER NOT NULL, author TEXT NOT NULL,
 updated_at TEXT NOT NULL, proposal TEXT NOT NULL, UNIQUE (season_id,name)
);
--> statement-breakpoint
CREATE TABLE plan_publications (
 id TEXT PRIMARY KEY NOT NULL, season_id TEXT NOT NULL REFERENCES seasons(id),
 title TEXT NOT NULL, author TEXT NOT NULL, published_at TEXT NOT NULL,
 created INTEGER NOT NULL, withdrawn_at TEXT, removed INTEGER
);
--> statement-breakpoint
CREATE TABLE plan_members (
 session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 publication_id TEXT NOT NULL REFERENCES plan_publications(id) ON DELETE CASCADE,
 snapshot TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX plan_batch_idx ON plan_members(publication_id);
--> statement-breakpoint
CREATE TABLE plan_revisions (
 scenario_id TEXT NOT NULL REFERENCES plan_scenarios(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, name TEXT NOT NULL, author TEXT NOT NULL,
 updated_at TEXT NOT NULL, proposal TEXT NOT NULL, PRIMARY KEY(scenario_id,revision)
);
