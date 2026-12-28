CREATE TABLE supervision_policy (
 id INTEGER PRIMARY KEY NOT NULL CHECK(id=1),
 revision TEXT NOT NULL,
 payload TEXT NOT NULL
);

