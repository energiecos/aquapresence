CREATE TABLE `member_files` (
	`swimmer_id` text NOT NULL,
	`season_id` text NOT NULL,
	`licence` integer DEFAULT false NOT NULL,
	`fee` integer DEFAULT false NOT NULL,
	`consent` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`swimmer_id`, `season_id`),
	FOREIGN KEY (`swimmer_id`) REFERENCES `swimmers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`season_id`) REFERENCES `seasons`(`id`) ON UPDATE no action ON DELETE cascade
);
