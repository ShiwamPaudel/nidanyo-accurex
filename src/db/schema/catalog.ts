import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";
import { idCol, timestamps, actorColumns } from "./_shared";
import { labs } from "./lab";
import type { RangeRow } from "@/lib/ref-ranges";

/** departments — organizational grouping for tests (Hematology, Biochemistry...). */
export const departments = sqliteTable("departments", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  name: text("name").notNull(),
  displayOrder: integer("display_order").notNull().default(0),
  /**
   * Billing-only departments (Dental, Radiology, Consultation…) are charged on a
   * bill but never produce a lab report from this system. Their tests get no
   * result entry, and a visit made up solely of them carries no report QR.
   */
  billingOnly: integer("billing_only", { mode: "boolean" }).notNull().default(false),
  /**
   * Report column visibility for this department's tests.
   *
   * Some departments never produce a unit or a reference range — a
   * Parasitology stool exam reports "Ova/cyst not seen" and nothing else — so
   * printing those columns leaves a blank strip down every line of the report.
   * Switching one off drops the whole column for that department's section
   * only; the remaining columns take the freed width.
   *
   * Both default to true, so every existing department keeps the four-column
   * layout it already prints. The stored reference-range/unit values are left
   * untouched — this hides them, it does not delete them, so flipping the
   * switch back restores the column exactly as it was.
   */
  showUnit: integer("show_unit", { mode: "boolean" }).notNull().default(true),
  showReferenceRange: integer("show_reference_range", { mode: "boolean" }).notNull().default(true),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** sample_types — configurable specimen types (Blood, Urine, Serum...). */
export const sampleTypes = sqliteTable("sample_types", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  name: text("name").notNull(),
  colorHex: text("color_hex"), // tube/label color hint
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/**
 * lab_lists — short lists of names the lab keeps in Settings and picks from:
 * units, methods and dropdown results (test form), antibiotics, organisms and antibiotic panels
 * (culture results). Tests and results store the name itself, so a report
 * never changes because a list did.
 */
export const labLists = sqliteTable("lab_lists", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  kind: text("kind", { enum: ["unit", "method", "antibiotic", "organism", "panel", "result"] }).notNull(),
  name: text("name").notNull(),
  /** Panels only: antibiotic ids, in print order. */
  itemIds: text("item_ids", { mode: "json" }).$type<string[]>(),
  ...timestamps,
});

/** referring_doctors — master list of referring doctors/clinics, admin-managed. */
export const referringDoctors = sqliteTable("referring_doctors", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  name: text("name").notNull(),
  qualification: text("qualification"), // e.g. MBBS, MD
  clinic: text("clinic"), // hospital / clinic name
  phone: text("phone"),
  commissionPercent: real("commission_percent").notNull().default(0),
  /** How often the lab usually settles this doctor's commission. Only sets the default range on the payout screen. */
  payoutCycle: text("payout_cycle", { enum: ["daily", "weekly", "monthly"] }).notNull().default("monthly"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** payment_modes — configurable (Cash, eSewa/QR, Card, Bank...). */
export const paymentModes = sqliteTable("payment_modes", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  name: text("name").notNull(),
  category: text("category", {
    enum: ["cash", "digital", "card", "bank", "other"],
  })
    .notNull()
    .default("other"),
  displayOrder: integer("display_order").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/**
 * tests — orderable test catalog. A test may have a single result value or
 * multiple parameters (see test_parameters). `resultType` covers single-value
 * tests; multi-parameter tests use the parameter rows instead.
 */
export const tests = sqliteTable(
  "tests",
  {
    id: idCol(),
    labId: text("lab_id")
      .notNull()
      .references(() => labs.id),
    name: text("name").notNull(),
    shortCode: text("short_code").notNull(),
    departmentId: text("department_id").references(() => departments.id),
    sampleTypeId: text("sample_type_id").references(() => sampleTypes.id),
    price: real("price").notNull().default(0),
    method: text("method"),
    unit: text("unit"),
    // Free-text note/description printed under this test on the report
    // (e.g. instrument/methodology statement).
    description: text("description"),
    // Single-value reference handling
    resultType: text("result_type", {
      enum: ["numeric", "text", "select", "pos_neg", "multi", "culture", "histopathology"],
    })
      .notNull()
      .default("numeric"),
    selectOptions: text("select_options", { mode: "json" }).$type<string[]>(),
    /** Dropdown results: the choice a new entry starts with, and the ones that print bold. */
    defaultValue: text("default_value"),
    boldOptions: text("bold_options", { mode: "json" }).$type<string[]>(),
    refRangeText: text("ref_range_text"), // free-text reference (when not numeric)
    refLow: real("ref_low"),
    refHigh: real("ref_high"),
    criticalLow: real("critical_low"),
    criticalHigh: real("critical_high"),
    /** Ranges by gender and age (see lib/ref-ranges.ts); null = one range for everyone. */
    refOverrides: text("ref_overrides", { mode: "json" }).$type<RangeRow[]>(),
    /** Print all of those rows as a table, not only the patient's own range. */
    refShowTable: integer("ref_show_table", { mode: "boolean" }).notNull().default(false),
    defaultRemarks: text("default_remarks"),
    tatHours: integer("tat_hours"), // expected turnaround time
    displayOrder: integer("display_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({
    labNameIdx: index("tests_lab_name_idx").on(t.labId, t.name),
    codeIdx: index("tests_code_idx").on(t.shortCode),
  }),
);

/**
 * test_parameters — sub-analytes for multi-parameter tests (e.g. CBC).
 * Supports gender- and age-specific reference ranges (`refOverrides`), as tests do.
 */
export const testParameters = sqliteTable(
  "test_parameters",
  {
    id: idCol(),
    testId: text("test_id")
      .notNull()
      .references(() => tests.id),
    name: text("name").notNull(),
    unit: text("unit"),
    resultType: text("result_type", {
      enum: ["numeric", "text", "select", "pos_neg"],
    })
      .notNull()
      .default("numeric"),
    selectOptions: text("select_options", { mode: "json" }).$type<string[]>(),
    /** Dropdown results: the choice a new entry starts with, and the ones that print bold. */
    defaultValue: text("default_value"),
    boldOptions: text("bold_options", { mode: "json" }).$type<string[]>(),
    refRangeText: text("ref_range_text"),
    refLow: real("ref_low"),
    refHigh: real("ref_high"),
    criticalLow: real("critical_low"),
    criticalHigh: real("critical_high"),
    /** Ranges by gender and age (see lib/ref-ranges.ts); null = one range for everyone. */
    refOverrides: text("ref_overrides", { mode: "json" }).$type<RangeRow[]>(),
    /** Print all of those rows as a table, not only the patient's own range. */
    refShowTable: integer("ref_show_table", { mode: "boolean" }).notNull().default(false),
    defaultRemarks: text("default_remarks"),
    displayOrder: integer("display_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => ({
    testIdx: index("test_parameters_test_idx").on(t.testId),
  }),
);

/**
 * test_groups — profiles/panels (CBC, LFT, Lipid Profile...) and packages.
 * A package (health checkup) bundles whole profiles plus individual tests:
 * its profiles live in `childGroupIds`, its loose tests in test_group_items.
 * On a visit, a package's profile tests keep their own profile heading on the
 * report, while the bill shows one package line.
 */
export const testGroups = sqliteTable("test_groups", {
  id: idCol(),
  labId: text("lab_id")
    .notNull()
    .references(() => labs.id),
  name: text("name").notNull(),
  shortCode: text("short_code"),
  kind: text("kind", { enum: ["profile", "package"] }).notNull().default("profile"),
  childGroupIds: text("child_group_ids", { mode: "json" }).$type<string[]>(),
  departmentId: text("department_id").references(() => departments.id),
  // pricing: "fixed" uses groupPrice, "sum" uses sum of included tests
  pricingMode: text("pricing_mode", { enum: ["fixed", "sum"] })
    .notNull()
    .default("fixed"),
  groupPrice: real("group_price").notNull().default(0),
  /** Free-text note printed on the report: a profile's after its tests, a package's after all results. */
  description: text("description"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
  ...actorColumns,
});

/** test_group_items — tests included in a group. */
export const testGroupItems = sqliteTable(
  "test_group_items",
  {
    id: idCol(),
    groupId: text("group_id")
      .notNull()
      .references(() => testGroups.id),
    testId: text("test_id")
      .notNull()
      .references(() => tests.id),
    displayOrder: integer("display_order").notNull().default(0),
  },
  (t) => ({
    groupIdx: index("test_group_items_group_idx").on(t.groupId),
  }),
);
