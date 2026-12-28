CREATE TABLE capacity_rules (
 group_id TEXT PRIMARY KEY NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 minimum INTEGER NOT NULL, maximum INTEGER NOT NULL,
 CHECK (minimum >= 0 AND minimum <= maximum AND maximum BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE admissions (
 id TEXT PRIMARY KEY NOT NULL,
 group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 first_name TEXT NOT NULL,last_name TEXT NOT NULL,birth_year INTEGER,
 rank INTEGER NOT NULL,revision TEXT NOT NULL,created_at TEXT NOT NULL,
 trial_session TEXT,trial_date TEXT,outcome TEXT CHECK(outcome IN ('present','absent','declined')),
 converted INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX admission_queue ON admissions(group_id,converted,rank);
--> statement-breakpoint
CREATE INDEX admission_session ON admissions(trial_session);

