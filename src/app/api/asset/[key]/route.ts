import { isReportImage, storage } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * Lab branding: letterhead, logo, signatures. Keys are random and the file
 * behind one never changes, so browsers and Vercel's CDN (s-maxage) keep it.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = decodeURIComponent((await params).key);
  const file = isReportImage(key) ? null : await storage.read(key);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
    },
  });
}
