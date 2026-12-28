CREATE TABLE `user_delegations` (
    `user_id` text PRIMARY KEY NOT NULL,
    `grants` text NOT NULL,
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);

