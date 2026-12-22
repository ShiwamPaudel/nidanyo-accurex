CREATE TABLE `cash_book` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`account` text NOT NULL,
	`type` text NOT NULL,
	`amount` real NOT NULL,
	`at` integer NOT NULL,
	`category` text,
	`party` text,
	`note` text,
	`ref_type` text,
	`ref_id` text,
	`ref_code` text,
	`transfer_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`void_reason` text,
	`voided_at` integer,
	`voided_by_name` text,
	`actor_name` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_book_account_at_idx` ON `cash_book` (`account`,`at`);--> statement-breakpoint
CREATE INDEX `cash_book_at_idx` ON `cash_book` (`at`);--> statement-breakpoint
CREATE INDEX `cash_book_ref_idx` ON `cash_book` (`ref_id`);--> statement-breakpoint
CREATE TABLE `doctor_payout_items` (
	`id` text PRIMARY KEY NOT NULL,
	`payout_id` text NOT NULL,
	`bill_id` text NOT NULL,
	`bill_code` text NOT NULL,
	`visit_code` text,
	`patient_name` text,
	`bill_date` integer NOT NULL,
	`net_amount` real NOT NULL,
	`percent` real NOT NULL,
	`commission` real NOT NULL,
	FOREIGN KEY (`payout_id`) REFERENCES `doctor_payouts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `doctor_payout_items_payout_idx` ON `doctor_payout_items` (`payout_id`);--> statement-breakpoint
CREATE INDEX `doctor_payout_items_bill_idx` ON `doctor_payout_items` (`bill_id`);--> statement-breakpoint
CREATE TABLE `doctor_payouts` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`doctor_id` text NOT NULL,
	`doctor_name` text NOT NULL,
	`period_from` integer NOT NULL,
	`period_to` integer NOT NULL,
	`bill_count` integer DEFAULT 0 NOT NULL,
	`net_billed` real DEFAULT 0 NOT NULL,
	`amount` real NOT NULL,
	`account` text NOT NULL,
	`reference` text,
	`note` text,
	`paid_at` integer NOT NULL,
	`paid_by_name` text,
	`status` text DEFAULT 'active' NOT NULL,
	`cancel_reason` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `doctor_payouts_doctor_paid_idx` ON `doctor_payouts` (`doctor_id`,`paid_at`);--> statement-breakpoint
CREATE TABLE `supplier_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`code` text NOT NULL,
	`supplier_id` text NOT NULL,
	`purchase_id` text NOT NULL,
	`amount` real NOT NULL,
	`account` text NOT NULL,
	`reference` text,
	`note` text,
	`paid_at` integer NOT NULL,
	`paid_by_name` text,
	`status` text DEFAULT 'active' NOT NULL,
	`cancel_reason` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`lab_id`) REFERENCES `labs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `supplier_payments_supplier_idx` ON `supplier_payments` (`supplier_id`,`paid_at`);--> statement-breakpoint
CREATE INDEX `supplier_payments_purchase_idx` ON `supplier_payments` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `supplier_payments_code_idx` ON `supplier_payments` (`code`);--> statement-breakpoint
ALTER TABLE `referring_doctors` ADD `payout_cycle` text DEFAULT 'monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE `bills` ADD `doctor_id` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `commission_percent` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bills` ADD `commission_payout_id` text;--> statement-breakpoint
CREATE INDEX `bills_doctor_payout_idx` ON `bills` (`doctor_id`,`commission_payout_id`);--> statement-breakpoint
ALTER TABLE `visits` ADD `referring_doctor_id` text;--> statement-breakpoint
ALTER TABLE `purchases` ADD `paid_amount` real DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Roles that can see financial reports also get Accounts (view and manage).
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'accounts.view')
WHERE EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE value = 'finance.reports.view')
  AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE value = 'accounts.view');--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'accounts.manage')
WHERE EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE value = 'finance.reports.view')
  AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE value = 'accounts.manage');
