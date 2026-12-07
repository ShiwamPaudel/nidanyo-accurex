import "server-only";
import { createHash, randomBytes } from "crypto";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { bills, departments, labSettings, patients, reportLinks, resultEntries, tests, visits, visitTests } from "@/db/schema";
import { secret } from "@/lib/auth/session";
import { publicBaseUrl } from "@/lib/report-engine";

/**
 * Patient portal API: lets a separate portal site sign patients in and list
 * their reports. How to use it: `docs/patient-portal-api.md`.
 *
 * Off until an admin creates a key (Settings → Patient Portal). The portal's
 * own server makes the calls, so the key never reaches a patient's browser.
 */

const PREFIX = "npk_";
const AUDIENCE = "patient-portal";
const MAX_VISITS = 100;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function newPortalKey() {
  const key = PREFIX + randomBytes(24).toString("hex");
  return { key, hash: sha256(key), hint: key.slice(-4) };
}

/** The lab a portal call is for, or null when the key is missing, wrong or revoked. */
async function authenticatePortal(req: Request) {
  const key = /^Bearer\s+(npk_[0-9a-f]{48})$/.exec(req.headers.get("authorization")?.trim() ?? "")?.[1];
  if (!key) return null;
  const row = (await db.select({ labId: labSettings.labId }).from(labSettings).where(eq(labSettings.portalKeyHash, sha256(key)))).at(0);
  return row?.labId ?? null;
}

export const portalJson = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });
export const portalError = (code: string, message: string, status: number) => portalJson({ error: code, message }, status);

export function portalRoute(handler: (req: Request, labId: string) => Promise<Response>) {
  return async (req: Request) => {
    try {
      const labId = await authenticatePortal(req);
      if (!labId) return portalError("invalid_key", "The portal key is missing, wrong or no longer active.", 401);
      return await handler(req, labId);
    } catch (e) {
      console.error("[portal]", e);
      return portalError("server_error", "Something went wrong. Please try again.", 500);
    }
  };
}

// ── Patient sign-in ───────────────────────────────────────────────────────

export function createPatientToken(labId: string, patientId: string) {
  return new SignJWT({ lab: labId }).setProtectedHeader({ alg: "HS256" }).setSubject(patientId).setAudience(AUDIENCE).setIssuedAt().setExpirationTime("1h").sign(secret());
}

/** The patient a token is for, if it is valid and theirs is still an active record. */
export async function patientFromToken(labId: string, token: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { audience: AUDIENCE });
    if (payload.lab !== labId || !payload.sub) return null;
    return (await db.select().from(patients).where(and(eq(patients.id, payload.sub), eq(patients.labId, labId), eq(patients.isActive, true)))).at(0) ?? null;
  } catch {
    return null;
  }
}

/** The last ten digits, so +977 98…, 98… and 98-… are the same number. */
const phoneDigits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-10);

/** A patient by the ID on their bill and the phone number the lab has for them. */
export async function findPatient(labId: string, code: string, phone: string) {
  const wanted = phoneDigits(phone);
  if (wanted.length < 7) return null;
  const patient = (await db.select().from(patients).where(and(eq(patients.labId, labId), eq(patients.code, code), eq(patients.isActive, true)))).at(0);
  return patient && phoneDigits(patient.phone) === wanted ? patient : null;
}

// ── Reports ───────────────────────────────────────────────────────────────

export interface PortalReport {
  visit: string;
  date: string;
  referredBy: string | null;
  tests: string[];
  /** partial = some tests are ready; the link shows those and fills in later. */
  status: "ready" | "partial" | "processing" | "payment_due";
  reportUrl: string | null;
}

/**
 * A patient's visits, newest first. A report has a link exactly when the QR code
 * on the bill would open it (see `resolvePublicReport`).
 */
export async function patientReports(labId: string, patientId: string): Promise<PortalReport[]> {
  const list = await db
    .select({ id: visits.id, code: visits.code, date: visits.visitDate, referredBy: visits.referredBy })
    .from(visits)
    .where(and(eq(visits.patientId, patientId), eq(visits.labId, labId), ne(visits.status, "cancelled")))
    .orderBy(desc(visits.visitDate))
    .limit(MAX_VISITS);
  if (list.length === 0) return [];
  const ids = list.map((v) => v.id);

  const [entries, billRows, links] = await db.batch([
    db
      .select({ visitId: resultEntries.visitId, status: resultEntries.status, testName: resultEntries.testName, groupName: visitTests.groupName, billingOnly: departments.billingOnly })
      .from(resultEntries)
      .leftJoin(visitTests, eq(visitTests.id, resultEntries.visitTestId))
      .leftJoin(tests, eq(tests.id, resultEntries.testId))
      .leftJoin(departments, eq(departments.id, tests.departmentId))
      .where(inArray(resultEntries.visitId, ids)),
    db.select({ visitId: bills.visitId, status: bills.status, clientId: bills.clientId, due: bills.dueAmount }).from(bills).where(inArray(bills.visitId, ids)),
    db.select({ visitId: reportLinks.visitId, token: reportLinks.token, isActive: reportLinks.isActive }).from(reportLinks).where(inArray(reportLinks.visitId, ids)),
  ]);
  const base = await publicBaseUrl(labId);

  return list.flatMap((v) => {
    const mine = entries.filter((e) => e.visitId === v.id && !e.billingOnly);
    if (mine.length === 0) return []; // consultation, X-ray…: no report
    const done = mine.filter((e) => e.status === "approved" || e.status === "dispatched").length;
    const bill = billRows.find((b) => b.visitId === v.id);
    const link = links.find((l) => l.visitId === v.id);
    const cleared = !!bill && bill.status !== "cancelled" && (!!bill.clientId || bill.due <= 0);
    const released = done > 0 && !!link && (link.isActive || cleared);
    return {
      visit: v.code,
      date: v.date.toISOString(),
      referredBy: v.referredBy,
      tests: [...new Set(mine.map((e) => e.groupName || e.testName))],
      status: released ? (done === mine.length ? ("ready" as const) : ("partial" as const)) : done > 0 && !cleared ? ("payment_due" as const) : ("processing" as const),
      reportUrl: released ? `${base}/r/${link.token}` : null,
    };
  });
}
