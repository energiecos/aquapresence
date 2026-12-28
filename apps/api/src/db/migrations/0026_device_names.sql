ALTER TABLE auth_sessions ADD device TEXT;
--> statement-breakpoint
ALTER TABLE device_push ADD device TEXT;
--> statement-breakpoint
ALTER TABLE device_locks ADD device TEXT;
