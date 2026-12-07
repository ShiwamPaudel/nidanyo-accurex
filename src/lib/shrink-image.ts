/**
 * Prepare a picked image for upload, in the browser: any format the browser can
 * open becomes a JPG/PNG/WebP sharp enough for A4 print and usually well under
 * 500 KB, so it uploads quickly and takes little storage.
 */
const MAX_EDGE = 2000; // px — about 270 dpi across an A4 page
const KEEP_AS_IS = ["image/png", "image/jpeg", "image/webp"];

export async function shrinkImage(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(`"${file.name}" can't be opened here. Please save it as JPG or PNG and try again.`);
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && file.size <= 300_000 && KEEP_AS_IS.includes(file.type)) return file;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; // transparent graphs print on white paper
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const encode = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88));
    let out = await encode("image/webp");
    // Older Safari can't write WebP and hands back a PNG instead.
    if (out?.type !== "image/webp") out = await encode("image/jpeg");
    if (!out) throw new Error(`"${file.name}" could not be read.`);
    return new File([out], "image", { type: out.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}
