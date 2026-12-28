CREATE TABLE timesheets (
 coach_id TEXT NOT NULL REFERENCES users(id),
 month TEXT NOT NULL,
 revision TEXT NOT NULL,
 payload TEXT NOT NULL,
 PRIMARY KEY(coach_id,month)
);

