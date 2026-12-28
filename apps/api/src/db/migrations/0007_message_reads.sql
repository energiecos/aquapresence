CREATE TABLE `message_reads` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`revision` text NOT NULL,
	PRIMARY KEY(`user_id`, `message_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`message_id`) REFERENCES `communications`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
INSERT INTO message_reads(user_id,message_id,revision)
SELECT author_id,id,updated_at FROM communications WHERE created_at=updated_at;
