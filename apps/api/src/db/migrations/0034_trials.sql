CREATE TABLE `training_files` (
	`id` text PRIMARY KEY NOT NULL,
	`training_id` text NOT NULL,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`training_id`) REFERENCES `trainings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `training_files_idx` ON `training_files` (`training_id`);--> statement-breakpoint
CREATE TABLE `trials` (
	`swimmer_id` text PRIMARY KEY NOT NULL,
	`source_id` text,
	`proposed_by` text,
	`created_at` text NOT NULL,
	`lead_by` text,
	`office_by` text,
	FOREIGN KEY (`swimmer_id`) REFERENCES `swimmers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `swimmers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`proposed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`office_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
UPDATE `user_delegations` SET `grants` = json_set(`grants`, '$.permissions', json_insert(coalesce(json_extract(`grants`, '$.permissions'), json('[]')), '$[#]', 'trials')) WHERE json_extract(`grants`, '$.staffProfile') = 'president' AND json_extract(`grants`, '$.grantGroups') IS NULL;
