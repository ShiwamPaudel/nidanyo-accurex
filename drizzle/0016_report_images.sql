CREATE TABLE `report_images` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`visit_id` text NOT NULL,
	`result_entry_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `report_images_visit_idx` ON `report_images` (`visit_id`);