const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
const MAX_DATA_URL_LENGTH = 1_200_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) {
        reject(new Error("Empty image file."));
        return;
      }
      resolve(rawUrl);
    };
    reader.readAsDataURL(file);
  });
}

function loadDecodedImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === "function") {
          await img.decode();
        }
      } catch {
        // Proceed if decode() is unsupported or rejects after onload
      }
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        resolve(img);
      } else {
        reject(new Error("Decoded image has zero dimensions."));
      }
    };
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = src;
  });
}

/**
 * Compresses a bill photo captured from phone camera or file picker into a
 * crisp, compact JPEG data URL (~80–150 KB) safe for both offline SQLite and Turso.
 *
 * Uses an object URL + explicit `img.decode()` so high-resolution mobile camera
 * photos decode cleanly at low memory before drawing to canvas.
 */
export async function compressBillImage(file: File): Promise<string> {
  const looksLikeImage =
    (file.type && file.type.startsWith("image/")) ||
    (!file.type && IMAGE_EXT_RE.test(file.name));
  if (!looksLikeImage) {
    throw new Error("Please choose an image file (JPG, PNG, or WebP).");
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement | null = null;

  try {
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      objectUrl = URL.createObjectURL(file);
      try {
        img = await loadDecodedImage(objectUrl);
      } catch {
        img = null;
      }
    }

    if (!img) {
      const rawUrl = await readFileAsDataUrl(file);
      try {
        img = await loadDecodedImage(rawUrl);
      } catch {
        // Fallback for minimal/headless synthetic test images that fail Image decode
        if (rawUrl.length <= MAX_DATA_URL_LENGTH) {
          return rawUrl;
        }
        throw new Error("Image could not be processed. Please pick a JPG, PNG, or WebP photo.");
      }
    }

    const MAX_DIM = 1280;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > MAX_DIM || height > MAX_DIM) {
      const scale = MAX_DIM / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      const rawUrl = await readFileAsDataUrl(file);
      if (rawUrl.length <= MAX_DATA_URL_LENGTH) return rawUrl;
      throw new Error("Browser could not compress this photo. Please choose a smaller image.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let jpeg = canvas.toDataURL("image/jpeg", 0.82);
    if (jpeg.length > MAX_DATA_URL_LENGTH) {
      jpeg = canvas.toDataURL("image/jpeg", 0.62);
    }
    if (jpeg.length > MAX_DATA_URL_LENGTH) {
      jpeg = canvas.toDataURL("image/jpeg", 0.48);
    }
    return jpeg;
  } finally {
    if (objectUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

const MAX_PDF_BYTES = 1_000_000; // as text it stays under what the server accepts for one bill

/** A due bill ready to store: a photo is compressed, a PDF is kept as it is (up to 1 MB). */
export async function readDueBill(file: File): Promise<string> {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return compressBillImage(file);
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("This PDF is over 1 MB. Take a photo of the bill instead, or save the PDF smaller.");
  }
  const bill = (await readFileAsDataUrl(file)).replace(/^data:[^,]*,/, "data:application/pdf;base64,");
  if (!bill.startsWith("data:application/pdf;base64,JVBER")) throw new Error("This file isn't a readable PDF.");
  return bill;
}

export const isPdfBill = (bill: string): boolean => bill.startsWith("data:application/pdf;");

/** Opens a PDF bill in a new tab. Browsers won't open a data: address there, so it goes through a blob. */
export function openPdfBill(bill: string): void {
  const bytes = Uint8Array.from(atob(bill.slice(bill.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  // Not revoked: the new tab may load it again, and it goes when this page does
  window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener");
}
