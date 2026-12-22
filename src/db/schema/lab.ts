import { sqliteTable, text, integer, index, blob } from "drizzle-orm/sqlite-core";
import { idCol, timestamps, actorColumns } from "./_shared";

/**
 * labs — top-level tenant. The schema is multi-lab ready; the MVP seeds one lab.
 */
export const labs = sqliteTable("labs", {
  id: idCol(),
  name: text("name").notNull(),
  code: text("code").notNull().unique(), // short slug, e.g. "demo"
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/**
 * lab_settings — per-lab profile + preferences. One row per lab.
 */
export const labSettings = sqliteTable("lab_settings", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  panVat: text("pan_vat"),
  // Display preferences
  calendarSystem: text("calendar_system", { enum: ["AD", "BS"] }).notNull().default("AD"),
  // Financial preferences
  currency: text("currency").notNull().default("NPR"),
  taxEnabled: integer("tax_enabled", { mode: "boolean" }).notNull().default(false),
  taxPercent: integer("tax_percent").notNull().default(0),
  // Report/bill layout preferences (margins in mm)
  reportMarginTopMm: integer("report_margin_top_mm").notNull().default(38),
  reportMarginBottomMm: integer("report_margin_bottom_mm").notNull().default(30),
  reportMarginXMm: integer("report_margin_x_mm").notNull().default(12),
  // Public link base + number prefixes
  shortLinkBaseUrl: text("short_link_base_url"),
  patientPrefix: text("patient_prefix").notNull().default("P"),
  visitPrefix: text("visit_prefix").notNull().default("V"),
  billPrefix: text("bill_prefix").notNull().default("B"),
  samplePrefix: text("sample_prefix").notNull().default("S"),
  // Public report extra verification (ask phone last 4 before showing)
  requirePhoneVerification: integer("require_phone_verification", { mode: "boolean" })
    .notNull()
    .default(false),
  // When true, a report for a visit with an outstanding due can only be printed
  // by an admin (settings manager). Non-admin staff (lab technicians, reception,
  // dispatch) are blocked until the due is cleared. Default false preserves the
  // existing behaviour for live labs until an admin opts in.
  restrictDuePrint: integer("restrict_due_print", { mode: "boolean" })
    .notNull()
    .default(false),
  /** "continuous" (B-000123 forever) or "fiscal_year" (B-82/83-000001, restarting each 1 Shrawan). Admin only, with password. */
  billNumbering: text("bill_numbering", { enum: ["continuous", "fiscal_year"] }).notNull().default("continuous"),
  // Report text the admin writes (Settings → Report Text). Null prints nothing.
  reportTextTop: text("report_text_top"), // every page, under the letterhead
  reportTextBottom: text("report_text_bottom"), // every page, above the footer
  reportTextEnd: text("report_text_end"), // once, last thing after the results
  reportTextAfterSignature: text("report_text_after_signature"),
  // Report signatures (Settings → Report Signatures).
  // approver = picked at each approval; fixed = the same on every report;
  // department = by the departments of the tests on the report.
  signatureMode: text("signature_mode", { enum: ["approver", "fixed", "department"] }).notNull().default("approver"),
  signaturePlacement: text("signature_placement", { enum: ["every_page", "end"] }).notNull().default("every_page"),
  // Key of the patient portal, hashed. Null = the portal API is off.
  portalKeyHash: text("portal_key_hash"),
  portalKeyHint: text("portal_key_hint"),
  /** Sample-label layout and printing (see src/lib/labels.ts for defaults). */
  labelConfig: text("label_config", { mode: "json" }).$type<Record<string, unknown>>(),
  ...timestamps,
  ...actorColumns,
});

/**
 * lab_assets — uploaded header/footer/logo/signature images via storage adapter.
 * `kind` distinguishes asset usage; `ownerUserId` links signatures to a doctor.
 */
export const labAssets = sqliteTable(
  "lab_assets",
  {
    id: idCol(),
    labId: text("lab_id")
      .notNull()
      .references(() => labs.id),
    kind: text("kind", {
      enum: ["report_header", "report_footer", "bill_header", "bill_footer", "logo", "signature"],
    }).notNull(),
    ownerUserId: text("owner_user_id"), // for signatures
    storageKey: text("storage_key").notNull(), // adapter key/path
    url: text("url").notNull(), // resolved public/serving url
    mimeType: text("mime_type"),
    width: integer("width"),
    height: integer("height"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({
    labKindIdx: index("lab_assets_lab_kind_idx").on(t.labId, t.kind),
  }),
);

/**
 * report_signatories — admin-managed signature blocks for reports: a signature
 * image over a name, designation and registration number. They print side by
 * side, ordered by displayOrder. Which ones a report carries is decided in
 * `src/lib/report-signatories.ts`. `userId` is the retired staff link.
 */
export const reportSignatories = sqliteTable(
  "report_signatories",
  {
    id: idCol(),
    labId: text("lab_id")
      .notNull()
      .references(() => labs.id),
    // -> users.id. Deliberately not a FK: a signature block must survive the
    // staff account being removed (it then simply stops matching any visit).
    userId: text("user_id"),
    name: text("name").notNull(),
    description: text("description"), // designation / qualification line
    registrationNo: text("registration_no"), // NHPC / NMC number line, as typed
    // Which reports carry this block when signatures are not picked at approval
    // (labSettings.signatureMode): every report, or those with a test from one
    // of these departments.
    allReports: integer("all_reports", { mode: "boolean" }).notNull().default(true),
    departmentIds: text("department_ids", { mode: "json" }).$type<string[]>(),
    storageKey: text("storage_key").notNull(), // storage adapter key
    url: text("url").notNull(), // resolved serving url
    mimeType: text("mime_type"),
    displayOrder: integer("display_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({
    labIdx: index("report_signatories_lab_idx").on(t.labId),
    labUserIdx: index("report_signatories_lab_user_idx").on(t.labId, t.userId),
  }),
);

/**
 * asset_blobs — raw bytes of uploaded files while no Vercel Blob store is
 * connected (src/lib/storage). Kept apart from the tables that list files so
 * those queries never load bytes. `key` matches their storage_key.
 */
export const assetBlobs = sqliteTable("asset_blobs", {
  key: text("key").primaryKey(),
  data: blob("data", { mode: "buffer" }).notNull(),
  mimeType: text("mime_type"),
  size: integer("size"),
  ...timestamps,
});
