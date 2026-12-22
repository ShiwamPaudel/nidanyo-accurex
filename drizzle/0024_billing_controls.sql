CREATE TABLE `cash_closings` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`user_id` text NOT NULL,
	`user_name` text NOT NULL,
	`from_at` integer NOT NULL,
	`to_at` integer NOT NULL,
	`cash_in` real DEFAULT 0 NOT NULL,
	`cash_out` real DEFAULT 0 NOT NULL,
	`expected` real DEFAULT 0 NOT NULL,
	`counted` real DEFAULT 0 NOT NULL,
	`difference` real DEFAULT 0 NOT NULL,
	`bank_in` real DEFAULT 0 NOT NULL,
	`handed_to` text,
	`note` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_closings_user_idx` ON `cash_closings` (`lab_id`,`user_id`,`to_at`);--> statement-breakpoint
CREATE INDEX `cash_closings_at_idx` ON `cash_closings` (`lab_id`,`to_at`);--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `bill_numbering` text DEFAULT 'continuous' NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `max_discount_percent` real;--> statement-breakpoint
ALTER TABLE `bill_items` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `bill_items` ADD `removed_reason` text;--> statement-breakpoint
ALTER TABLE `bill_items` ADD `removed_at` integer;--> statement-breakpoint
ALTER TABLE `bill_items` ADD `removed_by_name` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `print_count` integer DEFAULT 0 NOT NULL;