import { storage } from "@/lib/storage";
import { verifyReportImage } from "@/lib/report-images";

export const runtime = "nodejs";

/** A patient's report image. Only opens with a signed link (see lib/report-images.ts). */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = decodeURIComponent((await params).key);
  const q = new URL(req.url).searchParams;
  if (!verifyReportImage(key, q.get("e"), q.get("s"))) return new Response("Not found", { status: 404 });
  const file = await storage.read(key);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, {
    headers: {
      "Content-Type": file.contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400, immutable",
    },
  });
}
