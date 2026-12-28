CREATE TABLE trash (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('group','swimmer')),
 target_id TEXT NOT NULL, label TEXT NOT NULL, author TEXT NOT NULL,
 created_at TEXT NOT NULL, purge_after TEXT NOT NULL, summary TEXT NOT NULL, contents TEXT NOT NULL,
 UNIQUE(kind,target_id)
);
--> statement-breakpoint
CREATE TABLE trash_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 365)
);

