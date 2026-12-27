const A4 = { width: 595.28, height: 841.89 };
const POINTS_PER_PX = 0.75;

/** The size written in the JPEG itself: a browser may cap a very large picture. */
function jpegSize(jpeg: Uint8Array): { width: number; height: number } {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  let at = 2;
  while (at + 9 < jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1]!;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    at += 2 + view.getUint16(at + 2);
  }
  throw new Error("The invoice picture could not be read.");
}

/** A one-page PDF of a JPEG. An A4 page shrinks the picture until it fits; a receipt's page takes the picture's size. */
export function pdfOfJpeg(jpeg: Uint8Array, px: { width: number; height: number }, format: "a4" | "thermal"): Blob {
  const natural = { width: px.width * POINTS_PER_PX, height: px.height * POINTS_PER_PX };
  const page = format === "a4" ? A4 : natural;
  const scale = Math.min(page.width / natural.width, page.height / natural.height);
  const drawn = { width: natural.width * scale, height: natural.height * scale };
  const size = jpegSize(jpeg);

  const n = (value: number) => value.toFixed(2);
  const draw = `q ${n(drawn.width)} 0 0 ${n(drawn.height)} ${n((page.width - drawn.width) / 2)} ${n(page.height - drawn.height)} cm /Invoice Do Q`;
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? new TextEncoder().encode(part) : part;
    parts.push(bytes as Uint8Array<ArrayBuffer>);
    length += bytes.length;
  };
  const object = (...body: Array<string | Uint8Array>) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n`);
    body.forEach(add);
    add("\nendobj\n");
  };

  add("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.width)} ${n(page.height)}] /Resources << /XObject << /Invoice 5 0 R >> >> /Contents 4 0 R >>`
  );
  object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  object(
    `<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    jpeg,
    "\nendstream"
  );
  const xref = length;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) add(`${String(offset).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
