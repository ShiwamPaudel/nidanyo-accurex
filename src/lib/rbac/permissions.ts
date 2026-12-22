/**
 * Central permission registry. Permissions are simple string keys grouped by
 * module. Roles hold an array of these keys. UI navigation and server actions
 * both consult this list so access stays consistent.
 */

export const PERMISSIONS = {
  // Dashboard
  DASHBOARD_VIEW: "dashboard.view",

  // Patients
  PATIENT_VIEW: "patient.view",
  PATIENT_MANAGE: "patient.manage",

  // Visits & billing
  VISIT_VIEW: "visit.view",
  VISIT_CREATE: "visit.create",
  VISIT_CANCEL: "visit.cancel",
  BILL_VIEW: "bill.view",
  BILL_MANAGE: "bill.manage",
  PAYMENT_RECEIVE: "payment.receive",

  // Dues
  DUE_VIEW: "due.view",
  DUE_COLLECT: "due.collect",

  // Sample collection
  SAMPLE_VIEW: "sample.view",
  SAMPLE_MANAGE: "sample.manage",

  // Results
  RESULT_VIEW: "result.view",
  RESULT_ENTER: "result.enter",

  // Approval
  APPROVAL_VIEW: "approval.view",
  APPROVAL_ACT: "approval.act",

  // Reports & dispatch
  REPORT_VIEW: "report.view",
  DISPATCH_VIEW: "dispatch.view",
  DISPATCH_ACT: "dispatch.act",

  // Finance
  TRANSACTIONS_VIEW: "transactions.view",
  FINANCE_REPORTS_VIEW: "finance.reports.view",
  FINANCE_EXPORT: "finance.export",
  /** Cash & Bank, doctor commissions, supplier payments, expenses. */
  ACCOUNTS_VIEW: "accounts.view",
  ACCOUNTS_MANAGE: "accounts.manage",

  // Catalog (tests/groups)
  CATALOG_VIEW: "catalog.view",
  CATALOG_MANAGE: "catalog.manage",

  // Settings & admin
  SETTINGS_VIEW: "settings.view",
  SETTINGS_MANAGE: "settings.manage",
  USERS_MANAGE: "users.manage",
  ROLES_MANAGE: "roles.manage",
  AUDIT_VIEW: "audit.view",

  // SMS
  SMS_SEND: "sms.send",

  // Client accounts
  CLIENT_VIEW: "client.view",
  CLIENT_MANAGE: "client.manage",

  // Sample receiving
  SAMPLE_RECEIVE: "sample.receive",

  // Worklists & analyzers
  WORKLIST_VIEW: "worklist.view",
  ANALYZER_MANAGE: "analyzer.manage",

  // Send-outs
  SENDOUT_VIEW: "sendout.view",
  SENDOUT_MANAGE: "sendout.manage",

  // Quality control
  QC_VIEW: "qc.view",
  QC_ENTER: "qc.enter",
  QC_MANAGE: "qc.manage",

  // TAT & critical values
  TAT_VIEW: "tat.view",
  CRITICAL_LOG: "critical.log",

  // Inventory
  INVENTORY_VIEW: "inventory.view",
  INVENTORY_MANAGE: "inventory.manage",

  // Histopathology
  HISTO_VIEW: "histo.view",

  // Home / field collection
  HOME_COLLECTION_MANAGE: "homecollection.manage",
  FIELD_COLLECT: "field.collect",

  // Labels & printing
  LABEL_PRINT: "label.print",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: PermissionKey[] = Object.values(PERMISSIONS);

/** Human-friendly grouping for the roles editor UI. */
export const PERMISSION_GROUPS: { label: string; items: { key: PermissionKey; label: string }[] }[] = [
  {
    label: "Dashboard",
    items: [{ key: PERMISSIONS.DASHBOARD_VIEW, label: "View dashboard" }],
  },
  {
    label: "Patients",
    items: [
      { key: PERMISSIONS.PATIENT_VIEW, label: "View patients" },
      { key: PERMISSIONS.PATIENT_MANAGE, label: "Create / edit patients" },
    ],
  },
  {
    label: "Visits & Billing",
    items: [
      { key: PERMISSIONS.VISIT_VIEW, label: "View visits" },
      { key: PERMISSIONS.VISIT_CREATE, label: "Create visits" },
      { key: PERMISSIONS.VISIT_CANCEL, label: "Cancel / void visits" },
      { key: PERMISSIONS.BILL_VIEW, label: "View bills" },
      { key: PERMISSIONS.BILL_MANAGE, label: "Create / edit bills" },
      { key: PERMISSIONS.PAYMENT_RECEIVE, label: "Receive payments" },
    ],
  },
  {
    label: "Dues",
    items: [
      { key: PERMISSIONS.DUE_VIEW, label: "View dues" },
      { key: PERMISSIONS.DUE_COLLECT, label: "Collect dues" },
    ],
  },
  {
    label: "Sample Collection",
    items: [
      { key: PERMISSIONS.SAMPLE_VIEW, label: "View sample queue" },
      { key: PERMISSIONS.SAMPLE_MANAGE, label: "Collect / reject samples" },
    ],
  },
  {
    label: "Results",
    items: [
      { key: PERMISSIONS.RESULT_VIEW, label: "View results" },
      { key: PERMISSIONS.RESULT_ENTER, label: "Enter / submit results" },
    ],
  },
  {
    label: "Approval",
    items: [
      { key: PERMISSIONS.APPROVAL_VIEW, label: "View approval queue" },
      { key: PERMISSIONS.APPROVAL_ACT, label: "Approve / send back" },
    ],
  },
  {
    label: "Reports & Dispatch",
    items: [
      { key: PERMISSIONS.REPORT_VIEW, label: "View reports" },
      { key: PERMISSIONS.DISPATCH_VIEW, label: "View dispatch queue" },
      { key: PERMISSIONS.DISPATCH_ACT, label: "Dispatch reports" },
      { key: PERMISSIONS.SMS_SEND, label: "Send / resend SMS" },
    ],
  },
  {
    label: "Finance",
    items: [
      { key: PERMISSIONS.TRANSACTIONS_VIEW, label: "View transactions" },
      { key: PERMISSIONS.FINANCE_REPORTS_VIEW, label: "View financial reports" },
      { key: PERMISSIONS.FINANCE_EXPORT, label: "Export finance data" },
      { key: PERMISSIONS.ACCOUNTS_VIEW, label: "View Cash & Bank, doctor and supplier accounts" },
      { key: PERMISSIONS.ACCOUNTS_MANAGE, label: "Pay doctors and suppliers, record expenses" },
    ],
  },
  {
    label: "Catalog",
    items: [
      { key: PERMISSIONS.CATALOG_VIEW, label: "View tests & groups" },
      { key: PERMISSIONS.CATALOG_MANAGE, label: "Manage tests & groups" },
    ],
  },
  {
    label: "Client Accounts",
    items: [
      { key: PERMISSIONS.CLIENT_VIEW, label: "View client accounts" },
      { key: PERMISSIONS.CLIENT_MANAGE, label: "Manage clients, invoices & payments" },
    ],
  },
  {
    label: "Receiving, Worklists & Send-outs",
    items: [
      { key: PERMISSIONS.SAMPLE_RECEIVE, label: "Receive samples & manifests" },
      { key: PERMISSIONS.WORKLIST_VIEW, label: "View worklists" },
      { key: PERMISSIONS.ANALYZER_MANAGE, label: "Send worklists to machines" },
      { key: PERMISSIONS.SENDOUT_VIEW, label: "View send-outs" },
      { key: PERMISSIONS.SENDOUT_MANAGE, label: "Manage send-outs" },
      { key: PERMISSIONS.HISTO_VIEW, label: "Histopathology cases" },
    ],
  },
  {
    label: "Home Collection",
    items: [
      { key: PERMISSIONS.HOME_COLLECTION_MANAGE, label: "Book & assign home collections, approve add-on tests" },
      { key: PERMISSIONS.FIELD_COLLECT, label: "Collector mobile app (own assigned visits only)" },
      { key: PERMISSIONS.LABEL_PRINT, label: "Print sample barcode labels" },
    ],
  },
  {
    label: "Quality & Stock",
    items: [
      { key: PERMISSIONS.QC_VIEW, label: "View quality control" },
      { key: PERMISSIONS.QC_ENTER, label: "Enter QC runs" },
      { key: PERMISSIONS.QC_MANAGE, label: "Manage QC materials & corrective action" },
      { key: PERMISSIONS.TAT_VIEW, label: "View TAT & critical values" },
      { key: PERMISSIONS.CRITICAL_LOG, label: "Log critical-value calls" },
      { key: PERMISSIONS.INVENTORY_VIEW, label: "View inventory" },
      { key: PERMISSIONS.INVENTORY_MANAGE, label: "Receive / issue stock" },
    ],
  },
  {
    label: "Administration",
    items: [
      { key: PERMISSIONS.SETTINGS_VIEW, label: "View settings" },
      { key: PERMISSIONS.SETTINGS_MANAGE, label: "Manage settings" },
      { key: PERMISSIONS.USERS_MANAGE, label: "Manage users" },
      { key: PERMISSIONS.ROLES_MANAGE, label: "Manage roles" },
      { key: PERMISSIONS.AUDIT_VIEW, label: "View audit logs" },
    ],
  },
];
