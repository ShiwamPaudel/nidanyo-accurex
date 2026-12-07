import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { isReportImage } from "@/lib/storage";

/**
 * Links to report images are signed and short-lived. The page that shows them
 * has already checked who may see the report, so opening the image itself needs
 * no database lookup.
 */
const DAY = 86_400;

function sign(key: string, expires: number) {
  // Same fallback as the session cookie: required in production.
  const secret = process.env.SESSION_SECRET || (process.env.NODE_ENV === "production" ? "" : "nidanyo-dev-secret");
  if (!secret) throw new Error("SESSION_SECRET is not configured");
  return createHmac("sha256", secret).update(`report-image:${key}:${expires}`).digest("base64url");
}

/** Works for one to two days; unchanged within a day so the browser can cache it. */
export function reportImageUrl(key: string) {
  const expires = (Math.floor(Date.now() / 1000 / DAY) + 2) * DAY;
  return `/api/report-image/${key}?e=${expires}&s=${sign(key, expires)}`;
}

export function verifyReportImage(key: string, expires: string | null, signature: string | null) {
  const e = Number(expires);
  if (!signature || !isReportImage(key) || !(e > Date.now() / 1000)) return false;
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(key, e));
  return a.length === b.length && timingSafeEqual(a, b);
}
