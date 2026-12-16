CREATE TABLE `goods_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`purchase_id` text NOT NULL,
	`supplier_id` text NOT NULL,
	`lines` text NOT NULL,
	`amount` real DEFAULT 0 NOT NULL,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`closing_note` text,
	`closed_at` integer,
	`closed_by_name` text,
	`issued_at` integer NOT NULL,
	`issued_by_name` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `goods_notices_purchase_idx` ON `goods_notices` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `goods_notices_issued_idx` ON `goods_notices` (`issued_at`);--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`purchase_id` text NOT NULL,
	`item_id` text NOT NULL,
	`machine_id` text,
	`lot_no` text,
	`expiry_date` integer,
	`billed_qty` real NOT NULL,
	`received_qty` real NOT NULL,
	`later_qty` real DEFAULT 0 NOT NULL,
	`rate` real DEFAULT 0 NOT NULL,
	`short_reason` text,
	`remark` text,
	`display_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchase_items_purchase_idx` ON `purchase_items` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `purchase_items_item_idx` ON `purchase_items` (`item_id`);--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`supplier_id` text NOT NULL,
	`bill_no` text NOT NULL,
	`bill_date` integer NOT NULL,
	`received_at` integer NOT NULL,
	`subtotal` real DEFAULT 0 NOT NULL,
	`discount` real DEFAULT 0 NOT NULL,
	`vat` real DEFAULT 0 NOT NULL,
	`total` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'complete' NOT NULL,
	`notes` text,
	`cancel_reason` text,
	`received_by_name` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchases_received_idx` ON `purchases` (`received_at`);--> statement-breakpoint
CREATE INDEX `purchases_supplier_bill_idx` ON `purchases` (`supplier_id`,`bill_no`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`contact_person` text,
	`phone` text,
	`email` text,
	`address` text,
	`pan_no` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `analyzers` ADD `serial_no` text;--> statement-breakpoint
ALTER TABLE `analyzers` ADD `service_contact` text;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `pack_size` text;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `machine_id` text;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `supplier_id` text;--> statement-breakpoint
ALTER TABLE `inventory_lots` ADD `purchase_id` text;--> statement-breakpoint
CREATE INDEX `inventory_lots_purchase_idx` ON `inventory_lots` (`purchase_id`);--> statement-breakpoint
ALTER TABLE `inventory_txns` ADD `machine_id` text;--> statement-breakpoint
CREATE INDEX `inventory_txns_at_idx` ON `inventory_txns` (`at`);