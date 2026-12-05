CREATE TABLE `addon_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`job_id` text,
	`visit_id` text NOT NULL,
	`items` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`requested_by` text,
	`requested_by_name` text,
	`decided_by` text,
	`decided_by_name` text,
	`decided_at` integer,
	`decision_note` text,
	`amount_added` real,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `addon_requests_lab_status_idx` ON `addon_requests` (`lab_id`,`status`);--> statement-breakpoint
CREATE INDEX `addon_requests_visit_idx` ON `addon_requests` (`visit_id`);--> statement-breakpoint
CREATE TABLE `analyzer_test_maps` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`analyzer_id` text NOT NULL,
	`analyzer_code` text NOT NULL,
	`test_id` text NOT NULL,
	`parameter_id` text,
	`factor` real DEFAULT 1 NOT NULL,
	`decimals` integer,
	`send_in_orders` integer DEFAULT true NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`analyzer_id`) REFERENCES `analyzers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `analyzer_test_maps_analyzer_code_idx` ON `analyzer_test_maps` (`analyzer_id`,`analyzer_code`);--> statement-breakpoint
CREATE TABLE `client_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`client_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`rate` real NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `client_rates_client_idx` ON `client_rates` (`client_id`,`kind`,`ref_id`);--> statement-breakpoint
CREATE TABLE `collection_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`visit_id` text NOT NULL,
	`collector_id` text,
	`collector_name` text,
	`scheduled_at` integer NOT NULL,
	`address` text,
	`landmark` text,
	`contact_phone` text,
	`instructions` text,
	`status` text DEFAULT 'assigned' NOT NULL,
	`status_times` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`manifest_id` text,
	`cancel_reason` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `collection_jobs_collector_day_idx` ON `collection_jobs` (`collector_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `collection_jobs_lab_day_idx` ON `collection_jobs` (`lab_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `collection_jobs_visit_idx` ON `collection_jobs` (`visit_id`);--> statement-breakpoint
CREATE TABLE `interface_bridges` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`api_key_hash` text NOT NULL,
	`key_hint` text NOT NULL,
	`last_seen_at` integer,
	`version` text,
	`hostname` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `interface_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`bridge_id` text,
	`analyzer_id` text,
	`direction` text NOT NULL,
	`kind` text NOT NULL,
	`sample_code` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`summary` text,
	`raw` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `interface_messages_analyzer_at_idx` ON `interface_messages` (`analyzer_id`,`at`);--> statement-breakpoint
CREATE INDEX `interface_messages_lab_at_idx` ON `interface_messages` (`lab_id`,`at`);--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `label_config` text;--> statement-breakpoint
ALTER TABLE `test_groups` ADD `kind` text DEFAULT 'profile' NOT NULL;--> statement-breakpoint
ALTER TABLE `test_groups` ADD `child_group_ids` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `bridge_id` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `direction` text DEFAULT 'bi' NOT NULL;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `order_mode` text DEFAULT 'query' NOT NULL;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `transport` text DEFAULT 'tcp_client' NOT NULL;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `host` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `port` integer;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `serial_port` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `baud_rate` integer DEFAULT 9600;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `auto_verify` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `qc_prefix` text DEFAULT 'QC';--> statement-breakpoint
ALTER TABLE `analyzers` ADD `driver_options` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `last_seen_at` integer;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `last_error` text;