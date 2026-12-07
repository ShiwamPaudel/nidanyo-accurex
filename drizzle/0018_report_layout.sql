ALTER TABLE `lab_settings` ADD `report_text_top` text;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `report_text_bottom` text;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `report_text_end` text;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `report_text_after_signature` text;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `signature_mode` text DEFAULT 'approver' NOT NULL;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `signature_placement` text DEFAULT 'every_page' NOT NULL;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `portal_key_hash` text;--> statement-breakpoint
ALTER TABLE `lab_settings` ADD `portal_key_hint` text;--> statement-breakpoint
ALTER TABLE `report_signatories` ADD `registration_no` text;--> statement-breakpoint
ALTER TABLE `report_signatories` ADD `all_reports` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `report_signatories` ADD `department_ids` text;