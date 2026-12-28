-- New role: Lab Technologist. Same permissions as DEFAULT_ROLES in src/lib/rbac/roles.ts.
-- Skipped if the lab already has it. A new, empty database gets it from db:bootstrap instead.
INSERT INTO `roles` (`id`, `lab_id`, `key`, `name`, `description`, `permissions`, `is_system`, `is_active`)
SELECT
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-a' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  `labs`.`id`,
  'lab_technologist',
  'Lab Technologist',
  'Runs the bench: samples, results, quality control and approval.',
  '["dashboard.view","patient.view","visit.view","sample.view","sample.manage","sample.receive","label.print","worklist.view","analyzer.manage","result.view","result.enter","approval.view","approval.act","report.view","histo.view","sendout.view","sendout.manage","qc.view","qc.enter","qc.manage","tat.view","critical.log","inventory.view","inventory.manage"]',
  1,
  1
FROM `labs`
WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `key` = 'lab_technologist');
