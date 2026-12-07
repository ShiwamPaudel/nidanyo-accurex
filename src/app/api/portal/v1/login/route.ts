import { createPatientToken, findPatient, portalError, portalJson, portalRoute } from "@/lib/portal";
import { rateLimit, rateLimitReset } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** POST { patientId, phone } → a token for that patient, good for one hour. */
export const POST = portalRoute(async (req, labId) => {
  const body = (await req.json().catch(() => null)) as { patientId?: unknown; phone?: unknown } | null;
  const code = typeof body?.patientId === "string" ? body.patientId.trim().toUpperCase().slice(0, 32) : "";
  const phone = typeof body?.phone === "string" ? body.phone.slice(0, 32) : "";
  if (!code || !phone) return portalError("bad_request", "Send patientId and phone.", 400);

  // Per patient, not per IP: every call comes from the portal's server.
  const key = `portal:${code}`;
  const limit = await rateLimit(key, 5, 15 * 60);
  if (!limit.ok) return portalError("too_many_attempts", "Too many attempts. Please try again later.", 429);

  const patient = await findPatient(labId, code, phone);
  if (!patient) return portalError("not_found", "No patient matches that ID and phone number.", 404);
  await rateLimitReset(key);
  return portalJson({
    token: await createPatientToken(labId, patient.id),
    expiresIn: 3600,
    patient: { id: patient.code, name: patient.fullName },
  });
});
