/** Pixels for a stitch, whole so that none is blurred, quickest first. */
const STITCH = [2, 3, 5];

/**
 * Reads a QR code from a picture of a card. The reader (jsQR) shares nothing
 * with the encoder on purpose: it checks our drawing the way a stranger's
 * phone would.
 *
 * wide is how many stitches the picture is across. night says that the code
 * is light on dark: such a picture is turned over first, because the reader's
 * own way of trying both takes many seconds on embroidery.
 */
export async function readQr(picture: Blob, wide: number, night: boolean): Promise<string | null> {
  const [{ default: jsQR }, bitmap] = await Promise.all([import("jsqr"), createImageBitmap(picture)]);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    for (const stitch of STITCH) {
      canvas.width = wide * stitch;
      canvas.height = Math.round((bitmap.height / bitmap.width) * canvas.width);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (night) {
        for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] = 255 - data[i];
      }
      const code = jsQR(data, width, height, { inversionAttempts: "dontInvert" });
      if (code) return code.data || new TextDecoder().decode(Uint8Array.from(code.binaryData));
    }
    return null;
  } finally {
    bitmap.close();
  }
}
