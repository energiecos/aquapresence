CREATE TABLE `closures` (
	`id` text PRIMARY KEY NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`reason` text NOT NULL,
	`location` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `coach_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`coach_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`cents` integer NOT NULL,
	FOREIGN KEY (`coach_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `notices` (
	`id` text PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`audience` text NOT NULL,
	`level` text NOT NULL,
	`starts` text NOT NULL,
	`ends` text NOT NULL,
	`enabled` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `groups` ADD `priority` integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE `groups` ADD `coach_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `facility_closed` integer DEFAULT false NOT NULL;