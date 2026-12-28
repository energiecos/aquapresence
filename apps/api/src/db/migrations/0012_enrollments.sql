-- One group profile per enrollment keeps the original keys of attendance and offline mutations.
-- Unknown dates stay unknown. No link is inferred from names, birth dates or historical marks.
CREATE TABLE enrollments (
 swimmer_id TEXT PRIMARY KEY NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
 person_id TEXT NOT NULL,
 season_id TEXT NOT NULL REFERENCES seasons(id),
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL,
 CHECK (start_date <= end_date)
);
--> statement-breakpoint
CREATE INDEX enrollment_person_idx ON enrollments(person_id);

