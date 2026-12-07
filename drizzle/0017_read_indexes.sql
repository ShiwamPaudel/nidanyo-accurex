DROP INDEX `bills_pay_status_idx`;--> statement-breakpoint
CREATE INDEX `bills_lab_status_due_idx` ON `bills` (`lab_id`,`status`,`due_amount`);--> statement-breakpoint
CREATE INDEX `bills_lab_status_created_idx` ON `bills` (`lab_id`,`status`,`created_at`);--> statement-breakpoint
DROP INDEX `visits_status_idx`;--> statement-breakpoint
DROP INDEX `result_entries_visit_idx`;--> statement-breakpoint
DROP INDEX `result_entries_status_idx`;--> statement-breakpoint
DROP INDEX `result_entries_lab_status_idx`;--> statement-breakpoint
CREATE INDEX `result_entries_status_lab_idx` ON `result_entries` (`status`,`lab_id`);--> statement-breakpoint
CREATE INDEX `result_entries_sample_idx` ON `result_entries` (`sample_id`);--> statement-breakpoint
CREATE INDEX `result_entries_approved_idx` ON `result_entries` (`approved_at`);--> statement-breakpoint
CREATE INDEX `result_entries_critical_idx` ON `result_entries` (`updated_at`) WHERE has_critical = 1;--> statement-breakpoint
CREATE INDEX `result_entries_analyzer_idx` ON `result_entries` (`analyzer_id`,`updated_at`) WHERE analyzer_id is not null;--> statement-breakpoint
DROP INDEX `samples_status_idx`;--> statement-breakpoint
CREATE INDEX `samples_status_lab_collected_idx` ON `samples` (`status`,`lab_id`,`collected_at`);--> statement-breakpoint
CREATE INDEX `samples_lab_created_idx` ON `samples` (`lab_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `samples_received_idx` ON `samples` (`received_at`) WHERE received_at is not null;--> statement-breakpoint
CREATE INDEX `samples_manifest_idx` ON `samples` (`manifest_id`) WHERE manifest_id is not null;--> statement-breakpoint
CREATE INDEX `payments_patient_idx` ON `payments` (`patient_id`);