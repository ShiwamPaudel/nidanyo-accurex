import "server-only";
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { del, get, put } from "@vercel/blob";
import { db } from "@/db/client";
import { assetBlobs } from "@/db/schema";

/**
 * Uploaded files. Nothing to configure: once a Vercel Blob store (created as
 * PRIVATE) is connected to the project, Vercel sets BLOB_STORE_ID and new files
 * go there, so they use no Turso storage or reads. Until then they are kept in
 * the asset_blobs table.
 *
 * The key says where a file lives, so files saved before Blob was connected
 * keep working after it.
 */
const useBlob = !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const inBlob = (key: string) => key.startsWith("blob.");

/** "asset" is lab branding, served to anyone. "report-image" is patient data. */
type FileKind = "asset" | "report-image";
export const isReportImage = (key: string) => /^(blob\.)?report-image\./.test(key);

async function save(input: { data: Buffer; contentType: string; kind: FileKind }) {
  const ext = input.contentType.split("/")[1]?.replace(/[^a-z0-9].*$/, "") || "bin";
  const key = `${useBlob ? "blob." : ""}${input.kind}.${randomUUID()}.${ext}`;
  if (useBlob) {
    await put(key, input.data, { access: "private", contentType: input.contentType });
  } else {
    await db.insert(assetBlobs).values({ key, data: input.data, mimeType: input.contentType, size: input.data.length });
  }
  return { key, url: `/api/asset/${key}` };
}

async function read(key: string): Promise<{ body: BodyInit; contentType: string } | null> {
  if (inBlob(key)) {
    const file = await get(key, { access: "private" });
    return file?.statusCode === 200 ? { body: file.stream, contentType: file.blob.contentType } : null;
  }
  const row = (await db.select().from(assetBlobs).where(eq(assetBlobs.key, key))).at(0);
  return row ? { body: new Uint8Array(row.data), contentType: row.mimeType ?? "application/octet-stream" } : null;
}

async function remove(key: string) {
  if (inBlob(key)) await del(key);
  else await db.delete(assetBlobs).where(eq(assetBlobs.key, key));
}

export const storage = { save, read, remove };
