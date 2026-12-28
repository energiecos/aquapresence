CREATE TABLE season_intakes (
 source_id TEXT PRIMARY KEY NOT NULL REFERENCES seasons(id),
 target_id TEXT NOT NULL REFERENCES seasons(id),
 revision TEXT NOT NULL,
 digest TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','approved','applied')),
 payload TEXT NOT NULL,
 author TEXT NOT NULL REFERENCES users(id),
 updated_at TEXT NOT NULL
);

