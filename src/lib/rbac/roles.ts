import { PERMISSIONS as P, ALL_PERMISSIONS, type PermissionKey } from "./permissions";

export type RoleKey =
  | "super_admin"
  | "lab_admin"
  | "reception"
  | "sample_collection"
  | "lab_technician"
  | "lab_technologist"
  | "pathologist"
  | "accounts"
  | "dispatch"
  | "field_collector";

export interface RoleSeed {
  key: RoleKey;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: PermissionKey[];
}

/**
 * Standard roles seeded for every lab. Permissions follow the spec's
 * role-to-module mapping. Super Admin / Lab Admin get everything.
 */
export const DEFAULT_ROLES: RoleSeed[] = [
  {
    key: "super_admin",
    name: "Super Admin",
    description: "Product administrator — full access across the system.",
    isSystem: true,
    permissions: ALL_PERMISSIONS,
  },
  {
    key: "lab_admin",
    name: "Lab Admin",
    description: "Full access within the laboratory.",
    isSystem: true,
    permissions: ALL_PERMISSIONS,
  },
  {
    key: "reception",
    name: "Reception / Billing",
    description: "Registration, visits, billing, payments and dues.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.PATIENT_MANAGE,
      P.VISIT_VIEW,
      P.VISIT_CREATE,
      P.VISIT_CANCEL,
      P.BILL_VIEW,
      P.BILL_MANAGE,
      P.PAYMENT_RECEIVE,
      P.DUE_VIEW,
      P.DUE_COLLECT,
      P.CATALOG_VIEW,
      P.REPORT_VIEW,
      P.CLIENT_VIEW,
      P.HOME_COLLECTION_MANAGE,
      P.LABEL_PRINT,
    ],
  },
  {
    key: "sample_collection",
    name: "Sample Collection",
    description: "Sample queue, accessioning and specimen handling.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.SAMPLE_VIEW,
      P.SAMPLE_MANAGE,
      P.SAMPLE_RECEIVE,
      P.SENDOUT_VIEW,
      P.LABEL_PRINT,
      P.HOME_COLLECTION_MANAGE,
    ],
  },
  {
    key: "lab_technician",
    name: "Lab Technician",
    description: "Result entry and submission for approval.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.SAMPLE_VIEW,
      P.RESULT_VIEW,
      P.RESULT_ENTER,
      P.WORKLIST_VIEW,
      P.ANALYZER_MANAGE,
      P.SENDOUT_VIEW,
      P.SENDOUT_MANAGE,
      P.QC_VIEW,
      P.QC_ENTER,
      P.TAT_VIEW,
      P.CRITICAL_LOG,
      P.INVENTORY_VIEW,
      P.INVENTORY_MANAGE,
      P.HISTO_VIEW,
      P.SAMPLE_RECEIVE,
      P.LABEL_PRINT,
    ],
  },
  {
    key: "lab_technologist",
    name: "Lab Technologist",
    description: "Runs the bench: samples, results, quality control and approval.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.SAMPLE_VIEW,
      P.SAMPLE_MANAGE,
      P.SAMPLE_RECEIVE,
      P.LABEL_PRINT,
      P.WORKLIST_VIEW,
      P.ANALYZER_MANAGE,
      P.RESULT_VIEW,
      P.RESULT_ENTER,
      P.APPROVAL_VIEW,
      P.APPROVAL_ACT,
      P.REPORT_VIEW,
      P.HISTO_VIEW,
      P.SENDOUT_VIEW,
      P.SENDOUT_MANAGE,
      P.QC_VIEW,
      P.QC_ENTER,
      P.QC_MANAGE,
      P.TAT_VIEW,
      P.CRITICAL_LOG,
      P.INVENTORY_VIEW,
      P.INVENTORY_MANAGE,
    ],
  },
  {
    key: "pathologist",
    name: "Doctor / Pathologist",
    description: "Review, approve and sign results.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.RESULT_VIEW,
      P.APPROVAL_VIEW,
      P.APPROVAL_ACT,
      P.REPORT_VIEW,
      P.WORKLIST_VIEW,
      P.QC_VIEW,
      P.QC_MANAGE,
      P.TAT_VIEW,
      P.CRITICAL_LOG,
      P.HISTO_VIEW,
      P.SENDOUT_VIEW,
    ],
  },
  {
    key: "accounts",
    name: "Accounts",
    description: "Payments, dues, EOD and financial reports.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.BILL_VIEW,
      P.PAYMENT_RECEIVE,
      P.DUE_VIEW,
      P.DUE_COLLECT,
      P.TRANSACTIONS_VIEW,
      P.FINANCE_REPORTS_VIEW,
      P.FINANCE_EXPORT,
      P.ACCOUNTS_VIEW,
      P.ACCOUNTS_MANAGE,
      P.CLIENT_VIEW,
      P.CLIENT_MANAGE,
      P.INVENTORY_VIEW,
    ],
  },
  {
    key: "dispatch",
    name: "Dispatch",
    description: "Dispatch approved and cleared reports.",
    isSystem: true,
    permissions: [
      P.DASHBOARD_VIEW,
      P.PATIENT_VIEW,
      P.VISIT_VIEW,
      P.REPORT_VIEW,
      P.DISPATCH_VIEW,
      P.DISPATCH_ACT,
      P.SMS_SEND,
      P.SENDOUT_VIEW,
      P.TAT_VIEW,
    ],
  },
  {
    key: "field_collector",
    name: "Field Collector",
    description: "Home / collection-point sample collection on the mobile app. Cannot bill — can only suggest add-on tests for the front desk to approve.",
    isSystem: true,
    permissions: [P.FIELD_COLLECT],
  },
];

export const ROLE_LABELS: Record<RoleKey, string> = Object.fromEntries(
  DEFAULT_ROLES.map((r) => [r.key, r.name]),
) as Record<RoleKey, string>;
