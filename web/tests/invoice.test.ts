import { expect, it } from "vitest";
import { pdfOfJpeg } from "@/lib/invoice-pdf";
import { billChanges, billError, billTotals, buildDraftFromSource, withBillChanges, type BillSourceRow } from "@/lib/sale-bill";

const row: BillSourceRow = {
  uid: 1, rowNum: 1, memoId: 40, carName: "Premio", color: "pearl white", carReg: "Metro-Ga 11", customerMobile: "01",
  services: [{ name: "Wash", rate: "500" }, { name: "Polish", rate: "1500" }],
  grossTotal: "2000", discountAmount: "100", amountPaid: "1900", paymentStatus: "cash", accountHolder: "", dueReference: "",
};
const draft = () => buildDraftFromSource("customer", [row], 1, "2026-12-17");

it("finds nothing to save on an untouched invoice, whatever is typed in the printed-only boxes", () => {
  const untouched = billChanges(draft(), row);
  expect(untouched).toMatchObject({ lines: null, color: "pearl white", customerMobile: "01", discountAmount: "100.00", amountPaid: "1900.00" });
  expect(billChanges({ ...draft(), customerName: "A", odometer: "9", remarks: "B" }, row)).toEqual(untouched);
});

it("follows the total while the bill is fully paid, and names what is wrong", () => {
  const [wash, polish] = draft().items;
  const edited = { ...draft(), items: [wash!, { ...polish!, qty: "2" }], discountAmount: "250" };
  const changes = billChanges(edited, row);
  expect(changes).toMatchObject({ lines: [{ name: "Wash", amount: "500.00" }, { name: "Polish", amount: "3000.00" }], amountPaid: "3250.00" });
  const net = billTotals(edited).netPayable;
  expect(billError(changes, net)).toBeNull();
  expect(billError({ ...changes, amountPaid: "3251" }, net)).toMatch(/more than/);
  expect(billError({ ...changes, customerMobile: "0171" }, net)).toMatch(/11-digit/);
  expect(billError({ ...changes, paymentStatus: "account" }, net)).toMatch(/whose account/);

  // Once saved, the same invoice has nothing left to save
  const saved = withBillChanges(row, changes);
  expect(billChanges(edited, saved).lines).toBeNull();
  expect(saved.grossTotal).toBe("3500.00");
});

it("never shows staff on an invoice", () => {
  const texts = JSON.stringify([draft(), buildDraftFromSource("whole", [row, { ...row, uid: 2 }], null, "2026-12-17")]);
  expect(texts).not.toMatch(/served|staff/i);
});

it("puts any picture on exactly one PDF page", async () => {
  // Start of image, then a frame header: 8 bits, 3000 high, 2000 wide
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0x0b, 0xb8, 0x07, 0xd0, 1, 1, 0x11, 0, 0xff, 0xd9]);
  for (const [format, page] of [["a4", "0 0 595.28 841.89"], ["thermal", "0 0 600.00 2250.00"]] as const) {
    const pdf = Buffer.from(await pdfOfJpeg(jpeg, { width: 800, height: 3000 }, format).arrayBuffer()).toString("latin1");
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(1);
    expect(pdf).toContain(`/MediaBox [${page}]`);
    expect(pdf).toContain("/Width 2000 /Height 3000");
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    offsets.forEach((at, i) => expect(pdf.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
  }
  expect(() => pdfOfJpeg(new Uint8Array(20), { width: 1, height: 1 }, "a4")).toThrow("could not be read");
});
