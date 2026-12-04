CREATE TABLE `analyzers` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`department_id` text,
	`protocol` text DEFAULT 'astm' NOT NULL,
	`connection` text DEFAULT 'idle' NOT NULL,
	`last_result_at` integer,
	`notes` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `client_invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`client_id` text NOT NULL,
	`period_start` integer NOT NULL,
	`period_end` integer NOT NULL,
	`bill_ids` text NOT NULL,
	`bill_count` integer DEFAULT 0 NOT NULL,
	`amount` real DEFAULT 0 NOT NULL,
	`due_date` integer NOT NULL,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `client_invoices_client_idx` ON `client_invoices` (`client_id`);--> statement-breakpoint
CREATE TABLE `client_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`client_id` text NOT NULL,
	`invoice_id` text,
	`amount` real NOT NULL,
	`allocated` real DEFAULT 0 NOT NULL,
	`mode` text DEFAULT 'Bank' NOT NULL,
	`reference` text,
	`received_by` text,
	`received_by_name` text,
	`paid_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `client_payments_client_idx` ON `client_payments` (`client_id`);--> statement-breakpoint
CREATE TABLE `clients` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'clinic' NOT NULL,
	`contact_person` text,
	`phone` text,
	`email` text,
	`address` text,
	`price_list_name` text,
	`discount_percent` real DEFAULT 0 NOT NULL,
	`credit_limit` real DEFAULT 0 NOT NULL,
	`payment_terms_days` integer DEFAULT 30 NOT NULL,
	`portal_status` text DEFAULT 'none' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `clients_lab_idx` ON `clients` (`lab_id`);--> statement-breakpoint
CREATE TABLE `critical_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`result_entry_id` text NOT NULL,
	`visit_id` text NOT NULL,
	`analyte` text NOT NULL,
	`value` text NOT NULL,
	`flag` text NOT NULL,
	`called_to` text NOT NULL,
	`read_back` integer DEFAULT true NOT NULL,
	`notes` text,
	`called_by` text,
	`called_by_name` text,
	`called_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `critical_calls_entry_idx` ON `critical_calls` (`result_entry_id`);--> statement-breakpoint
CREATE INDEX `critical_calls_lab_idx` ON `critical_calls` (`lab_id`,`called_at`);--> statement-breakpoint
CREATE TABLE `histo_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`case_no` text NOT NULL,
	`result_entry_id` text NOT NULL,
	`visit_id` text NOT NULL,
	`specimen` text,
	`clinical_history` text,
	`blocks` integer DEFAULT 0 NOT NULL,
	`slides` integer DEFAULT 0 NOT NULL,
	`stain` text DEFAULT 'H&E',
	`stage` text DEFAULT 'received' NOT NULL,
	`stage_times` text NOT NULL,
	`template_id` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `histo_cases_entry_idx` ON `histo_cases` (`result_entry_id`);--> statement-breakpoint
CREATE INDEX `histo_cases_lab_stage_idx` ON `histo_cases` (`lab_id`,`stage`);--> statement-breakpoint
CREATE TABLE `histo_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`gross` text,
	`microscopic` text,
	`diagnosis` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT 'reagent' NOT NULL,
	`unit` text DEFAULT 'unit' NOT NULL,
	`reorder_level` real DEFAULT 0 NOT NULL,
	`unit_cost` real DEFAULT 0 NOT NULL,
	`supplier` text,
	`test_id` text,
	`tests_per_unit` real,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `inventory_lots` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_no` text NOT NULL,
	`expiry_date` integer,
	`qty_received` real NOT NULL,
	`qty_remaining` real NOT NULL,
	`unit_cost` real DEFAULT 0 NOT NULL,
	`received_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inventory_lots_item_idx` ON `inventory_lots` (`item_id`);--> statement-breakpoint
CREATE TABLE `inventory_txns` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`type` text NOT NULL,
	`qty` real NOT NULL,
	`note` text,
	`actor_id` text,
	`actor_name` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inventory_txns_item_at_idx` ON `inventory_txns` (`item_id`,`at`);--> statement-breakpoint
CREATE TABLE `partner_labs` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`contact` text,
	`phone` text,
	`turnaround_days` integer DEFAULT 3 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `qc_materials` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`analyte` text NOT NULL,
	`test_id` text,
	`analyzer_id` text,
	`level` integer DEFAULT 1 NOT NULL,
	`lot_no` text NOT NULL,
	`unit` text,
	`mean` real NOT NULL,
	`sd` real NOT NULL,
	`expiry_date` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `qc_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`material_id` text NOT NULL,
	`value` real NOT NULL,
	`z_score` real NOT NULL,
	`status` text NOT NULL,
	`violations` text NOT NULL,
	`corrective_action` text,
	`reviewed_by_name` text,
	`entered_by` text,
	`entered_by_name` text,
	`run_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`material_id`) REFERENCES `qc_materials`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `qc_runs_material_run_idx` ON `qc_runs` (`material_id`,`run_at`);--> statement-breakpoint
CREATE TABLE `sample_manifests` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`client_id` text,
	`courier_name` text,
	`packed_at` integer,
	`received_at` integer,
	`received_by` text,
	`received_by_name` text,
	`temperature_c` real,
	`status` text DEFAULT 'in_transit' NOT NULL,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sample_manifests_lab_status_idx` ON `sample_manifests` (`lab_id`,`status`);--> statement-breakpoint
CREATE TABLE `sendouts` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`visit_id` text NOT NULL,
	`result_entry_id` text NOT NULL,
	`test_name` text NOT NULL,
	`partner_lab_id` text NOT NULL,
	`partner_lab_name` text NOT NULL,
	`status` text DEFAULT 'to_send' NOT NULL,
	`tracking_no` text,
	`cost` real DEFAULT 0 NOT NULL,
	`sent_at` integer,
	`expected_at` integer,
	`received_at` integer,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sendouts_lab_status_idx` ON `sendouts` (`lab_id`,`status`);--> statement-breakpoint
ALTER TABLE `bills` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `visits` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `result_entries` ADD `analyzer_id` text;--> statement-breakpoint
ALTER TABLE `result_entries` ADD `sent_to_analyzer_at` integer;--> statement-breakpoint
ALTER TABLE `result_entries` ADD `result_source` text;--> statement-breakpoint
ALTER TABLE `samples` ADD `manifest_id` text;--> statement-breakpoint
ALTER TABLE `samples` ADD `received_at` integer;--> statement-breakpoint
ALTER TABLE `samples` ADD `received_by` text;--> statement-breakpoint
ALTER TABLE `samples` ADD `received_by_name` text;--> statement-breakpoint
ALTER TABLE `samples` ADD `receive_condition` text;