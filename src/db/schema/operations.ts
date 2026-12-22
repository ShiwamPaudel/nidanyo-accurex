import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";
import { idCol, timestamps, actorColumns } from "./_shared";
import { labs } from "./lab";

/*
 * Reference-lab operations: client accounts, sample receiving, analyzers and
 * worklists, send-outs, quality control, critical-value calls, inventory and
 * histopathology case tracking.
 */

// ── Client accounts ────────────────────────────────────────────────────────

/** clients — hospitals, clinics, collection centres and corporates billed on credit. */
export const clients = sqliteTable(
  "clients",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // CL-0001
    name: text("name").notNull(),
    type: text("type", { enum: ["hospital", "clinic", "collection_centre", "corporate", "insurance"] })
      .notNull()
      .default("clinic"),
    contactPerson: text("contact_person"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    /** Price list: flat discount on catalogue rates for this client's bills. */
    priceListName: text("price_list_name"),
    discountPercent: real("discount_percent").notNull().default(0),
    creditLimit: real("credit_limit").notNull().default(0),
    paymentTermsDays: integer("payment_terms_days").notNull().default(30),
    portalStatus: text("portal_status", { enum: ["none", "invited", "active"] }).notNull().default("none"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ labIdx: index("clients_lab_idx").on(t.labId) }),
);

/** client_invoices — monthly (or any period) statements of a client's bills. */
export const clientInvoices = sqliteTable(
  "client_invoices",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // INV-2612-001
    clientId: text("client_id").notNull().references(() => clients.id),
    periodStart: integer("period_start", { mode: "timestamp" }).notNull(),
    periodEnd: integer("period_end", { mode: "timestamp" }).notNull(),
    billIds: text("bill_ids", { mode: "json" }).$type<string[]>().notNull(),
    billCount: integer("bill_count").notNull().default(0),
    amount: real("amount").notNull().default(0),
    dueDate: integer("due_date", { mode: "timestamp" }).notNull(),
    notes: text("notes"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ clientIdx: index("client_invoices_client_idx").on(t.clientId) }),
);

/** client_payments — lump-sum payments from a client, allocated to its oldest dues. */
export const clientPayments = sqliteTable(
  "client_payments",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    clientId: text("client_id").notNull().references(() => clients.id),
    invoiceId: text("invoice_id"),
    amount: real("amount").notNull(),
    allocated: real("allocated").notNull().default(0),
    mode: text("mode").notNull().default("Bank"),
    reference: text("reference"),
    receivedBy: text("received_by"),
    receivedByName: text("received_by_name"),
    paidAt: integer("paid_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    ...timestamps,
  },
  (t) => ({ clientIdx: index("client_payments_client_idx").on(t.clientId) }),
);

/**
 * client_rates — a client's agreed rate for one test, profile or package.
 * Anything without a row here is billed at the catalogue rate less the
 * client's flat discount (clients.discountPercent).
 */
export const clientRates = sqliteTable(
  "client_rates",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    clientId: text("client_id").notNull().references(() => clients.id),
    kind: text("kind", { enum: ["test", "group"] }).notNull(),
    refId: text("ref_id").notNull(),
    rate: real("rate").notNull(),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ clientIdx: index("client_rates_client_idx").on(t.clientId, t.kind, t.refId) }),
);

// ── Home / field collection ───────────────────────────────────────────────

export const JOB_STATUSES = ["assigned", "en_route", "arrived", "collected", "delivered", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * collection_jobs — a home or collection-point visit by a field collector.
 * The bill is made at the front desk first; the job tells the collector who
 * to visit, where, and which tubes to draw.
 */
export const collectionJobs = sqliteTable(
  "collection_jobs",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // HC-00012
    visitId: text("visit_id").notNull(),
    collectorId: text("collector_id"),
    collectorName: text("collector_name"),
    scheduledAt: integer("scheduled_at", { mode: "timestamp" }).notNull(),
    address: text("address"),
    landmark: text("landmark"),
    contactPhone: text("contact_phone"),
    instructions: text("instructions"), // e.g. fasting, 2nd floor
    status: text("status", { enum: JOB_STATUSES }).notNull().default("assigned"),
    statusTimes: text("status_times", { mode: "json" }).$type<Partial<Record<JobStatus, number>>>().notNull(),
    latitude: real("latitude"),
    longitude: real("longitude"),
    manifestId: text("manifest_id"),
    cancelReason: text("cancel_reason"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({
    collectorDayIdx: index("collection_jobs_collector_day_idx").on(t.collectorId, t.scheduledAt),
    labDayIdx: index("collection_jobs_lab_day_idx").on(t.labId, t.scheduledAt),
    visitIdx: index("collection_jobs_visit_idx").on(t.visitId),
  }),
);

export type AddonItem = { kind: "test" | "group"; refId: string; name: string; price: number };

/**
 * addon_requests — extra tests the patient asked the collector for. The
 * collector cannot bill: the request waits at the front desk, and on approval
 * the tests are added to the visit and its bill.
 */
export const addonRequests = sqliteTable(
  "addon_requests",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    jobId: text("job_id"),
    visitId: text("visit_id").notNull(),
    items: text("items", { mode: "json" }).$type<AddonItem[]>().notNull(),
    note: text("note"),
    status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull().default("pending"),
    requestedBy: text("requested_by"),
    requestedByName: text("requested_by_name"),
    decidedBy: text("decided_by"),
    decidedByName: text("decided_by_name"),
    decidedAt: integer("decided_at", { mode: "timestamp" }),
    decisionNote: text("decision_note"),
    amountAdded: real("amount_added"),
    ...timestamps,
  },
  (t) => ({ labStatusIdx: index("addon_requests_lab_status_idx").on(t.labId, t.status), visitIdx: index("addon_requests_visit_idx").on(t.visitId) }),
);

// ── Sample receiving ───────────────────────────────────────────────────────

/** sample_manifests — a courier box of samples from a collection centre / client. */
export const sampleManifests = sqliteTable(
  "sample_manifests",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // MF-261204-03
    clientId: text("client_id"),
    courierName: text("courier_name"),
    packedAt: integer("packed_at", { mode: "timestamp" }),
    receivedAt: integer("received_at", { mode: "timestamp" }),
    receivedBy: text("received_by"),
    receivedByName: text("received_by_name"),
    temperatureC: real("temperature_c"),
    status: text("status", { enum: ["in_transit", "receiving", "received"] }).notNull().default("in_transit"),
    notes: text("notes"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ labStatusIdx: index("sample_manifests_lab_status_idx").on(t.labId, t.status) }),
);

// ── Analyzers & worklists ──────────────────────────────────────────────────

/**
 * interface_bridges — the Nidanyo Bridge program running on a PC inside the
 * lab. It holds the serial/TCP links to the analyzers and the label printers,
 * and talks to this server over HTTPS with its own API key (stored hashed).
 */
export const interfaceBridges = sqliteTable("interface_bridges", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(), // "Main lab PC"
  apiKeyHash: text("api_key_hash").notNull(),
  keyHint: text("key_hint").notNull(), // last 4 characters, for recognition
  lastSeenAt: integer("last_seen_at", { mode: "timestamp" }),
  version: text("version"),
  hostname: text("hostname"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
  ...actorColumns,
});

/** analyzers — instruments the lab interfaces with, per bench/department. */
export const analyzers = sqliteTable("analyzers", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(), // as the lab calls it
  departmentId: text("department_id"),
  protocol: text("protocol", { enum: ["astm", "hl7", "file"] }).notNull().default("astm"),
  connection: text("connection", { enum: ["connected", "idle", "offline"] }).notNull().default("idle"),
  lastResultAt: integer("last_result_at", { mode: "timestamp" }),
  notes: text("notes"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  // ── Interface link (run by the bridge) ──
  bridgeId: text("bridge_id"),
  /** uni = results only; bi = the analyzer also receives its orders. */
  direction: text("direction", { enum: ["uni", "bi"] }).notNull().default("bi"),
  /** query = the analyzer asks for a tube's tests when it reads the barcode; batch = orders are pushed ahead. */
  orderMode: text("order_mode", { enum: ["query", "batch"] }).notNull().default("query"),
  transport: text("transport", { enum: ["tcp_client", "tcp_server", "serial"] }).notNull().default("tcp_client"),
  host: text("host"),
  port: integer("port"),
  serialPort: text("serial_port"),
  baudRate: integer("baud_rate").default(9600),
  /** Results with every value in range and no instrument flag go straight to approval. */
  autoVerify: integer("auto_verify", { mode: "boolean" }).notNull().default(false),
  /** Sample IDs starting with this prefix are control runs and go to QC. */
  qcPrefix: text("qc_prefix").default("QC"),
  /** Protocol quirks for this model (sample id field, separators…), JSON. */
  driverOptions: text("driver_options", { mode: "json" }).$type<Record<string, unknown>>(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp" }),
  lastError: text("last_error"),
  // ── Kept by the lab on the Machines screen ──
  serialNo: text("serial_no"),
  serviceContact: text("service_contact"),
  ...timestamps,
});

/**
 * analyzer_test_maps — the analyzer's own channel code for each LIS test or
 * parameter ("GLU" ↔ Glucose (F)). Used both ways: orders go down as
 * analyzer codes, results come back and land on the mapped parameter.
 */
export const analyzerTestMaps = sqliteTable(
  "analyzer_test_maps",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    analyzerId: text("analyzer_id").notNull().references(() => analyzers.id),
    analyzerCode: text("analyzer_code").notNull(),
    testId: text("test_id").notNull(),
    parameterId: text("parameter_id"), // null = single-value test
    /** Multiply the instrument value (unit conversion), then round. */
    factor: real("factor").notNull().default(1),
    decimals: integer("decimals"),
    /** Send this code in orders (off for calculated / always-reported channels). */
    sendInOrders: integer("send_in_orders", { mode: "boolean" }).notNull().default(true),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => ({ analyzerCodeIdx: index("analyzer_test_maps_analyzer_code_idx").on(t.analyzerId, t.analyzerCode) }),
);

/** interface_messages — log of every order, query and result passing the interface. */
export const interfaceMessages = sqliteTable(
  "interface_messages",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    bridgeId: text("bridge_id"),
    analyzerId: text("analyzer_id"),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    kind: text("kind", { enum: ["result", "query", "order", "qc", "status", "error"] }).notNull(),
    sampleCode: text("sample_code"),
    status: text("status", { enum: ["ok", "partial", "error", "ignored"] }).notNull().default("ok"),
    summary: text("summary"),
    raw: text("raw"),
    at: integer("at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => ({ analyzerAtIdx: index("interface_messages_analyzer_at_idx").on(t.analyzerId, t.at), labAtIdx: index("interface_messages_lab_at_idx").on(t.labId, t.at) }),
);

// ── Send-outs ──────────────────────────────────────────────────────────────

/** partner_labs — reference labs this lab sends tests out to. */
export const partnerLabs = sqliteTable("partner_labs", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(),
  contact: text("contact"),
  phone: text("phone"),
  turnaroundDays: integer("turnaround_days").notNull().default(3),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** sendouts — a test referred to a partner lab, tracked until its result returns. */
export const sendouts = sqliteTable(
  "sendouts",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // SO-000123
    visitId: text("visit_id").notNull(),
    resultEntryId: text("result_entry_id").notNull(),
    testName: text("test_name").notNull(),
    partnerLabId: text("partner_lab_id").notNull(),
    partnerLabName: text("partner_lab_name").notNull(),
    status: text("status", { enum: ["to_send", "sent", "received", "cancelled"] }).notNull().default("to_send"),
    trackingNo: text("tracking_no"),
    cost: real("cost").notNull().default(0),
    sentAt: integer("sent_at", { mode: "timestamp" }),
    expectedAt: integer("expected_at", { mode: "timestamp" }),
    receivedAt: integer("received_at", { mode: "timestamp" }),
    notes: text("notes"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ labStatusIdx: index("sendouts_lab_status_idx").on(t.labId, t.status) }),
);

// ── Quality control ────────────────────────────────────────────────────────

/** qc_materials — one control level of one analyte on one analyzer, with its target. */
export const qcMaterials = sqliteTable("qc_materials", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  analyte: text("analyte").notNull(), // Glucose
  testId: text("test_id"), // patient test this control guards
  analyzerId: text("analyzer_id"),
  level: integer("level").notNull().default(1),
  lotNo: text("lot_no").notNull(),
  unit: text("unit"),
  mean: real("mean").notNull(),
  sd: real("sd").notNull(),
  expiryDate: integer("expiry_date", { mode: "timestamp" }),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** qc_runs — a control measurement, evaluated against Westgard rules. */
export const qcRuns = sqliteTable(
  "qc_runs",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    materialId: text("material_id").notNull().references(() => qcMaterials.id),
    value: real("value").notNull(),
    zScore: real("z_score").notNull(),
    status: text("status", { enum: ["accepted", "warning", "rejected"] }).notNull(),
    violations: text("violations", { mode: "json" }).$type<string[]>().notNull(),
    correctiveAction: text("corrective_action"),
    reviewedByName: text("reviewed_by_name"),
    enteredBy: text("entered_by"),
    enteredByName: text("entered_by_name"),
    runAt: integer("run_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    ...timestamps,
  },
  (t) => ({ materialRunIdx: index("qc_runs_material_run_idx").on(t.materialId, t.runAt) }),
);

// ── Critical values ────────────────────────────────────────────────────────

/** critical_calls — record of a critical result phoned to the clinician. */
export const criticalCalls = sqliteTable(
  "critical_calls",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    resultEntryId: text("result_entry_id").notNull(),
    visitId: text("visit_id").notNull(),
    analyte: text("analyte").notNull(),
    value: text("value").notNull(),
    flag: text("flag").notNull(),
    calledTo: text("called_to").notNull(),
    readBack: integer("read_back", { mode: "boolean" }).notNull().default(true),
    notes: text("notes"),
    calledBy: text("called_by"),
    calledByName: text("called_by_name"),
    calledAt: integer("called_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    ...timestamps,
  },
  (t) => ({ entryIdx: index("critical_calls_entry_idx").on(t.resultEntryId), labIdx: index("critical_calls_lab_idx").on(t.labId, t.calledAt) }),
);

// ── Inventory ──────────────────────────────────────────────────────────────

/** suppliers — who the lab buys reagents and consumables from. */
export const suppliers = sqliteTable("suppliers", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  panNo: text("pan_no"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
  ...actorColumns,
});

export const ITEM_CATEGORIES = ["reagent", "kit", "consumable", "media", "control", "calibrator", "other"] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

/** inventory_items — reagents, kits and consumables, each belonging to a machine. */
export const inventoryItems = sqliteTable("inventory_items", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(),
  category: text("category", { enum: ITEM_CATEGORIES }).notNull().default("reagent"),
  unit: text("unit").notNull().default("unit"), // kit, box, can, pack
  packSize: text("pack_size"), // 4 × 40 mL
  /** The machine (analyzers.id) that uses it; null = general use. */
  machineId: text("machine_id"),
  supplierId: text("supplier_id"),
  reorderLevel: real("reorder_level").notNull().default(0),
  /** Rate on the latest purchase. */
  unitCost: real("unit_cost").notNull().default(0),
  /** No longer used (Dec 2026): stock was once linked to tests. See machineId / supplierId. */
  supplier: text("supplier"),
  testId: text("test_id"),
  testsPerUnit: real("tests_per_unit"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** inventory_lots — stock by lot and expiry (issued first-expiry-first-out). */
export const inventoryLots = sqliteTable(
  "inventory_lots",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    itemId: text("item_id").notNull().references(() => inventoryItems.id),
    purchaseId: text("purchase_id"), // null = opening stock
    lotNo: text("lot_no").notNull(),
    /** End of the expiry day at the lab; null = does not expire. */
    expiryDate: integer("expiry_date", { mode: "timestamp" }),
    qtyReceived: real("qty_received").notNull(),
    qtyRemaining: real("qty_remaining").notNull(),
    unitCost: real("unit_cost").notNull().default(0),
    receivedAt: integer("received_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    ...timestamps,
  },
  (t) => ({ itemIdx: index("inventory_lots_item_idx").on(t.itemId), purchaseIdx: index("inventory_lots_purchase_idx").on(t.purchaseId) }),
);

/** inventory_txns — every stock movement. qty is positive in, negative out. */
export const inventoryTxns = sqliteTable(
  "inventory_txns",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    itemId: text("item_id").notNull(),
    lotId: text("lot_id"),
    /** The machine it was issued to. */
    machineId: text("machine_id"),
    type: text("type", { enum: ["receive", "issue", "usage", "adjust", "expire"] }).notNull(),
    qty: real("qty").notNull(),
    note: text("note"),
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    at: integer("at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => ({ itemAtIdx: index("inventory_txns_item_at_idx").on(t.itemId, t.at), atIdx: index("inventory_txns_at_idx").on(t.at) }),
);

/** purchases — one supplier bill and the goods that came with it. */
export const purchases = sqliteTable(
  "purchases",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // PUR-00001
    supplierId: text("supplier_id").notNull().references(() => suppliers.id),
    billNo: text("bill_no").notNull(),
    billDate: integer("bill_date", { mode: "timestamp" }).notNull(),
    receivedAt: integer("received_at", { mode: "timestamp" }).notNull(),
    subtotal: real("subtotal").notNull().default(0),
    discount: real("discount").notNull().default(0),
    vat: real("vat").notNull().default(0),
    total: real("total").notNull().default(0),
    /** Paid to the supplier so far (supplier_payments). Owed = total − credited GNR − paid. */
    paidAmount: real("paid_amount").notNull().default(0),
    /** short = billed goods are still missing. */
    status: text("status", { enum: ["complete", "short", "cancelled"] }).notNull().default("complete"),
    notes: text("notes"),
    cancelReason: text("cancel_reason"),
    receivedByName: text("received_by_name"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ receivedIdx: index("purchases_received_idx").on(t.receivedAt), supplierBillIdx: index("purchases_supplier_bill_idx").on(t.supplierId, t.billNo) }),
);

export const SHORT_REASONS = ["not_received", "damaged", "wrong_item", "expired"] as const;
export type ShortReason = (typeof SHORT_REASONS)[number];

/** purchase_items — a line of the bill: what was billed against what arrived. */
export const purchaseItems = sqliteTable(
  "purchase_items",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    purchaseId: text("purchase_id").notNull().references(() => purchases.id),
    itemId: text("item_id").notNull().references(() => inventoryItems.id),
    machineId: text("machine_id"), // the item's machine on the day
    lotNo: text("lot_no"),
    expiryDate: integer("expiry_date", { mode: "timestamp" }),
    billedQty: real("billed_qty").notNull(),
    /** Accepted into stock when the bill was entered. */
    receivedQty: real("received_qty").notNull(),
    /** Missing goods the supplier delivered afterwards. */
    laterQty: real("later_qty").notNull().default(0),
    rate: real("rate").notNull().default(0),
    shortReason: text("short_reason", { enum: SHORT_REASONS }),
    remark: text("remark"),
    displayOrder: integer("display_order").notNull().default(0),
    ...timestamps,
  },
  (t) => ({ purchaseIdx: index("purchase_items_purchase_idx").on(t.purchaseId), itemIdx: index("purchase_items_item_idx").on(t.itemId) }),
);

export type NoticeLine = { purchaseItemId: string; itemName: string; unit: string; machine: string | null; billedQty: number; receivedQty: number; shortQty: number; rate: number; reason: ShortReason; remark: string | null };

/** goods_notices — GNR: Goods Not Received notice sent to the supplier. Lines are as issued. */
export const goodsNotices = sqliteTable(
  "goods_notices",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // GNR-00001
    purchaseId: text("purchase_id").notNull().references(() => purchases.id),
    supplierId: text("supplier_id").notNull().references(() => suppliers.id),
    lines: text("lines", { mode: "json" }).$type<NoticeLine[]>().notNull(),
    amount: real("amount").notNull().default(0),
    note: text("note"),
    status: text("status", { enum: ["open", "delivered", "credited", "cancelled"] }).notNull().default("open"),
    closingNote: text("closing_note"), // credit note no. or reason
    closedAt: integer("closed_at", { mode: "timestamp" }),
    closedByName: text("closed_by_name"),
    issuedAt: integer("issued_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    issuedByName: text("issued_by_name"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ purchaseIdx: index("goods_notices_purchase_idx").on(t.purchaseId), issuedIdx: index("goods_notices_issued_idx").on(t.issuedAt) }),
);

// ── Histopathology ─────────────────────────────────────────────────────────

export const HISTO_STAGES = ["received", "grossed", "processed", "slides_ready", "reporting", "signed_out"] as const;
export type HistoStage = (typeof HISTO_STAGES)[number];

/** histo_cases — a histopathology / cytology specimen tracked through the bench. */
export const histoCases = sqliteTable(
  "histo_cases",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    caseNo: text("case_no").notNull(), // HP-26-0412
    resultEntryId: text("result_entry_id").notNull(),
    visitId: text("visit_id").notNull(),
    specimen: text("specimen"),
    clinicalHistory: text("clinical_history"),
    blocks: integer("blocks").notNull().default(0),
    slides: integer("slides").notNull().default(0),
    stain: text("stain").default("H&E"),
    stage: text("stage", { enum: HISTO_STAGES }).notNull().default("received"),
    stageTimes: text("stage_times", { mode: "json" }).$type<Partial<Record<HistoStage, number>>>().notNull(),
    templateId: text("template_id"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ entryIdx: index("histo_cases_entry_idx").on(t.resultEntryId), labStageIdx: index("histo_cases_lab_stage_idx").on(t.labId, t.stage) }),
);

/** histo_templates — reusable gross / microscopy / diagnosis text. */
export const histoTemplates = sqliteTable("histo_templates", {
  id: idCol(),
  labId: text("lab_id").notNull().references(() => labs.id),
  name: text("name").notNull(),
  gross: text("gross"),
  microscopic: text("microscopic"),
  diagnosis: text("diagnosis"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});
