CREATE TABLE `lab_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`item_ids` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `test_parameters` ADD `ref_show_table` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tests` ADD `ref_overrides` text;--> statement-breakpoint
ALTER TABLE `tests` ADD `ref_show_table` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Units and methods already typed on tests start the lists.
INSERT INTO `lab_lists` (`id`, `lab_id`, `kind`, `name`)
SELECT lower(hex(randomblob(16))), lab_id, 'unit', u FROM (
	SELECT lab_id, trim(unit) AS u FROM `tests` WHERE trim(coalesce(unit, '')) <> ''
	UNION
	SELECT t.lab_id, trim(p.unit) FROM `test_parameters` p JOIN `tests` t ON p.test_id = t.id WHERE trim(coalesce(p.unit, '')) <> ''
);--> statement-breakpoint
INSERT INTO `lab_lists` (`id`, `lab_id`, `kind`, `name`)
SELECT lower(hex(randomblob(16))), lab_id, 'method', m FROM (
	SELECT DISTINCT lab_id, trim(method) AS m FROM `tests` WHERE trim(coalesce(method, '')) <> ''
);
