import { patientFromToken, patientReports, portalError, portalJson, portalRoute } from "@/lib/portal";

export const runtime = "nodejs";

/** GET with X-Patient-Token → that patient's reports, newest first. */
export const GET = portalRoute(async (req, labId) => {
  const patient = await patientFromToken(labId, req.headers.get("x-patient-token"));
  if (!patient) return portalError("signed_out", "The patient needs to sign in again.", 401);
  return portalJson({ patient: { id: patient.code, name: patient.fullName }, reports: await patientReports(labId, patient.id) });
});
