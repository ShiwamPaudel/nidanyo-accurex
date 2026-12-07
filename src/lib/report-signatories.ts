/**
 * Which signature blocks a report prints.
 *
 * The lab chooses how (Settings → Report Signatures):
 *   • approver   — whoever approves picks them; stored on the visit.
 *   • fixed      — every block marked "every report".
 *   • department — those, plus the blocks of the departments on the report.
 *
 * In the last two, each test's signatures are worked out when it is approved
 * and stored with that approval (result_approvals.signatory_ids). The report
 * prints the union for the tests it shows, so a report already handed out
 * doesn't change when the settings do, and printing only some of the tests
 * prints only their signatures.
 */

/** Most signature blocks an approver can pick for one report. */
export const MAX_REPORT_SIGNATORIES = 3;

export type SignatureMode = "approver" | "fixed" | "department";
export type SignaturePlacement = "every_page" | "end";

export interface SignatoryRow {
  id: string;
  userId: string | null;
  name: string;
  description: string | null;
  registrationNo: string | null;
  url: string;
  displayOrder: number;
  allReports: boolean;
  departmentIds: string[] | null;
}

export type PickedSignatory = Pick<SignatoryRow, "id" | "name" | "description" | "registrationNo" | "url">;

const strip = ({ id, name, description, registrationNo, url }: SignatoryRow): PickedSignatory => ({ id, name, description, registrationNo, url });

/** The blocks that sign a test of this department, when they aren't picked at approval. */
export function signatoriesForDepartment<T extends Pick<SignatoryRow, "allReports" | "departmentIds">>(
  rows: T[],
  mode: "fixed" | "department",
  departmentId: string | null,
): T[] {
  return rows.filter((r) => r.allReports || (mode === "department" && !!departmentId && !!r.departmentIds?.includes(departmentId)));
}

/**
 * LEGACY rule, for visits approved before signatures were recorded at approval:
 * lab-wide blocks, plus the block linked to the staff member who registered the
 * visit (`userId`), first.
 */
function legacySignatories(rows: SignatoryRow[], createdById: string | null | undefined): PickedSignatory[] {
  const labWide = rows.filter((r) => !r.userId);
  if (labWide.length === rows.length) return rows.map(strip);
  // If they have no block, none is printed: better a missing signature than the
  // wrong person's on a medical document.
  const staff = createdById ? rows.filter((r) => r.userId === createdById) : [];
  return [...staff, ...labWide].map(strip);
}

/**
 * The signatures for a report, in print order (left to right).
 * @param rows        Active signatories, sorted by displayOrder.
 * @param perTest     The signatory ids stored with each printed test's approval.
 */
export function pickReportSignatories(
  rows: SignatoryRow[],
  visit: { reportSignatoryIds?: string[] | null; createdBy?: string | null },
  perTest: (string[] | null)[],
): PickedSignatory[] {
  // Picked by the approver, in the order they picked them. A signature since
  // deleted simply drops out.
  const chosen = visit.reportSignatoryIds;
  if (chosen && chosen.length > 0) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    return chosen.flatMap((id) => byId.get(id) ?? []).map(strip);
  }
  const ids = new Set(perTest.flatMap((x) => x ?? []));
  if (ids.size > 0) return rows.filter((r) => ids.has(r.id)).map(strip);
  return legacySignatories(rows, visit.createdBy);
}
