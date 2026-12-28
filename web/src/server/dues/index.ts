import Decimal from "decimal.js";
import {
  DUE_REFERENCES,
  isAccountPayHolder,
  isDueReference,
  type AccountPayHolder,
  type DueCollectionChannel,
  type DueReference,
} from "@/lib/constants";
import { runTransaction, type Db } from "@/lib/db";
import { subMoney, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface DuePaymentLog {
  id: number;
  amount: string;
  discountAmount: string;
  paidDate: string;
  paymentMethod: DueCollectionChannel;
  accountHolder: AccountPayHolder | null;
  note: string;
}

export interface DueRecord {
  dueId: number;
  saleId: number;
  memoId: number;
  dueDate: string;
  dueReceivedDate: string | null;
  customerMobile: string;
  carName: string;
  carColor: string;
  carReg: string;
  serviceName: string;
  staffName: string;
  grossTotal: string | null;
  discountAmount: string | null;
  /** Discount given on this due across installments/adjustments. */
  dueDiscount: string;
  referenceName: DueReference | null;
  hasBillImage: boolean;
  /** Left out of the fully paid list, which would be too large with every photo in it. */
  billImage: string | null;
  dueTotal: string;
  dueReceived: string;
  remaining: string;
  payments: DuePaymentLog[];
}

export interface ReferenceDueSummary {
  reference: DueReference;
  count: number;
  totalOutstanding: string;
}

export interface TodayDueCollectionItem {
  id: number;
  dueId: number;
  memoId: number;
  carName: string;
  carReg: string;
  customerMobile: string;
  referenceName: DueReference | null;
  paymentMethod: DueCollectionChannel;
  accountHolder: AccountPayHolder | null;
  amount: string;
  discountAmount: string;
  paidDate: string;
  /** 1 for the first payment on this due, 2 for the second, and so on. */
  installmentNo: number;
  dueTotal: string;
  /** What was still owed right after this payment. */
  remainingAfter: string;
}

export interface TodayDueCollectionsSummary {
  items: TodayDueCollectionItem[];
  totalAmount: string;
  byChannel: Record<DueCollectionChannel, string>;
}

const PRIOR_COLLECTION_NOTE = "Legacy prior collection";

function normalizeChannel(raw: string | null | undefined): DueCollectionChannel {
  const lower = (raw ?? "cash").toLowerCase();
  if (lower === "bkash" || lower === "nagad" || lower === "card" || lower === "account") return lower;
  return "cash";
}

/** The fully paid list shows this many, newest first; searching finds the older ones. */
export const PAID_DUES_SHOWN = 300;

export async function listDues(
  db: Db,
  options?: {
    query?: string;
    pendingOnly?: boolean;
    /** Dues that were paid in full, instead of the open ones. */
    fullyPaid?: boolean;
    reference?: DueReference | "legacy" | "all";
  }
): Promise<{
  items: DueRecord[];
  totalOutstanding: string;
  totalCount: number;
  referenceSummaries: ReferenceDueSummary[];
  legacySummary: { count: number; totalOutstanding: string };
}> {
  const query = options?.query?.trim() ?? "";
  const refFilter = options?.reference ?? "all";
  const fullyPaid = Boolean(options?.fullyPaid);
  const pendingClause = fullyPaid
    ? "(CAST(d.due_received AS REAL) > 0 OR EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id AND CAST(COALESCE(p.discount_amount, '0') AS REAL) > 0)) AND CAST(d.due_received AS REAL) >= CAST(d.due_total AS REAL)"
    : options?.pendingOnly
      ? "CAST(d.due_total AS REAL) > 0 AND CAST(d.due_received AS REAL) < CAST(d.due_total AS REAL)"
      : "CAST(d.due_total AS REAL) > CAST(d.due_received AS REAL)";

  const [rowsRaw, paymentRowsRaw, svcLinksRaw, staffLinksRaw] = await db.batchRead([
    {
      sql: `SELECT
              d.due_id,
              d.memo_id_id AS sale_id,
              COALESCE(s.memo_id, 0) AS memo_id,
              d.due_date,
              d.due_received_date,
              COALESCE(s.customer_name, '') AS customer_name,
              COALESCE(s.car_name, '') AS car_name,
              COALESCE(s.color, '') AS color,
              COALESCE(s.car_reg, '') AS car_reg,
              COALESCE(sv.service_name, '—') AS service_name,
              COALESCE(st.stuff_name, '—') AS stuff_name,
              m.gross_total,
              m.discount_amount,
              dm.reference_name,
              dm.bill_image IS NOT NULL AND dm.bill_image <> '' AS has_bill_image,
              ${fullyPaid ? "NULL" : "dm.bill_image"} AS bill_image,
              CAST(d.due_total AS TEXT) AS due_total,
              CAST(d.due_received AS TEXT) AS due_received
            FROM main_dues d
            JOIN main_sale s ON s.sale_id = d.memo_id_id
            LEFT JOIN main_service sv ON sv.service_id = s.service_id
            LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            LEFT JOIN app_due_meta dm ON dm.due_id = d.due_id
            WHERE ${pendingClause}
              AND (
                ? = ''
                OR COALESCE(s.customer_name, '') LIKE '%' || ? || '%'
                OR COALESCE(s.car_name, '') LIKE '%' || ? || '%'
                OR COALESCE(s.car_reg, '') LIKE '%' || ? || '%'
                OR COALESCE(dm.reference_name, '') LIKE '%' || ? || '%'
                OR CAST(s.memo_id AS TEXT) LIKE '%' || ? || '%'
              )
            ORDER BY ${
              fullyPaid
                ? `d.due_received_date DESC, d.due_id DESC LIMIT ${PAID_DUES_SHOWN}`
                : "s.memo_id DESC, d.due_id DESC"
            }`,
      args: [query, query, query, query, query, query],
    },
    {
      sql: `SELECT id, due_id, amount, COALESCE(discount_amount, '0') AS discount_amount,
                   paid_date, COALESCE(payment_method, 'cash') AS payment_method,
                   account_holder, COALESCE(note, '') AS note
            FROM app_due_payment
            ORDER BY paid_date DESC, id DESC`,
      args: [],
    },
    {
      sql: `SELECT asv.sale_id, COALESCE(sv.service_name, '—') AS service_name
            FROM app_sale_service asv
            LEFT JOIN main_service sv ON sv.service_id = asv.service_id
            WHERE asv.sale_id IN (SELECT d.memo_id_id FROM main_dues d WHERE ${pendingClause})
            ORDER BY asv.sale_id ASC, asv.sort_order ASC, asv.service_id ASC`,
      args: [],
    },
    {
      sql: `SELECT ass.sale_id, COALESCE(st.stuff_name, '—') AS stuff_name
            FROM app_sale_staff ass
            LEFT JOIN main_stuff st ON st.stuff_id = ass.stuff_id
            WHERE ass.sale_id IN (SELECT d.memo_id_id FROM main_dues d WHERE ${pendingClause})
            ORDER BY ass.sale_id ASC, ass.sort_order ASC, ass.stuff_id ASC`,
      args: [],
    },
  ]);

  const rows = (rowsRaw ?? []) as Array<{
    due_id: number;
    sale_id: number;
    memo_id: number;
    due_date: string;
    due_received_date: string | null;
    customer_name: string;
    car_name: string;
    color: string;
    car_reg: string;
    service_name: string;
    stuff_name: string;
    gross_total: string | null;
    discount_amount: string | null;
    reference_name: string | null;
    has_bill_image: number;
    bill_image: string | null;
    due_total: string;
    due_received: string;
  }>;

  const paymentRows = (paymentRowsRaw ?? []) as Array<{
    id: number;
    due_id: number;
    amount: string;
    discount_amount: string;
    paid_date: string;
    payment_method: string;
    account_holder: string | null;
    note: string;
  }>;

  const servicesBySale = new Map<number, string[]>();
  for (const s of (svcLinksRaw ?? []) as Array<{ sale_id: number; service_name: string }>) {
    const arr = servicesBySale.get(s.sale_id) ?? [];
    arr.push(s.service_name.trim() || "—");
    servicesBySale.set(s.sale_id, arr);
  }

  const staffBySale = new Map<number, string[]>();
  for (const s of (staffLinksRaw ?? []) as Array<{ sale_id: number; stuff_name: string }>) {
    const arr = staffBySale.get(s.sale_id) ?? [];
    arr.push(s.stuff_name.trim() || "—");
    staffBySale.set(s.sale_id, arr);
  }

  const paymentsByDue = new Map<number, DuePaymentLog[]>();
  const dueDiscountByDue = new Map<number, Decimal>();
  for (const p of paymentRows) {
    const arr = paymentsByDue.get(p.due_id) ?? [];
    const disc = Decimal.max(0, toDecimal(p.discount_amount));
    if (disc.gt(0)) {
      dueDiscountByDue.set(p.due_id, (dueDiscountByDue.get(p.due_id) ?? new Decimal(0)).plus(disc));
    }
    arr.push({
      id: p.id,
      amount: toMoneyString(p.amount),
      discountAmount: toMoneyString(disc),
      paidDate: p.paid_date,
      paymentMethod: normalizeChannel(p.payment_method),
      accountHolder: isAccountPayHolder(p.account_holder) ? p.account_holder : null,
      note: p.note,
    });
    paymentsByDue.set(p.due_id, arr);
  }

  // Compute live summaries across all 4 authorized references + legacy dues
  const refTotals = new Map<DueReference, { count: number; total: Decimal }>();
  for (const ref of DUE_REFERENCES) {
    refTotals.set(ref, { count: 0, total: new Decimal(0) });
  }
  let legacyCount = 0;
  let legacyTotal = new Decimal(0);

  const allItems: DueRecord[] = rows.map((r) => {
    const remaining = Decimal.max(0, subMoney(r.due_total, r.due_received));
    const refName = isDueReference(r.reference_name) ? r.reference_name : null;
    if (refName) {
      const bucket = refTotals.get(refName)!;
      bucket.count += 1;
      bucket.total = bucket.total.plus(remaining);
    } else {
      legacyCount += 1;
      legacyTotal = legacyTotal.plus(remaining);
    }

    const multiSvc = servicesBySale.get(r.sale_id);
    const multiStaff = staffBySale.get(r.sale_id);
    return {
      dueId: r.due_id,
      saleId: r.sale_id,
      memoId: r.memo_id,
      dueDate: r.due_date,
      dueReceivedDate: r.due_received_date,
      customerMobile: r.customer_name,
      carName: r.car_name,
      carColor: r.color,
      carReg: r.car_reg,
      serviceName: multiSvc && multiSvc.length > 0 ? multiSvc.join(", ") : r.service_name,
      staffName: multiStaff && multiStaff.length > 0 ? multiStaff.join(", ") : r.stuff_name,
      grossTotal: r.gross_total ? toMoneyString(r.gross_total) : null,
      discountAmount: r.discount_amount ? toMoneyString(r.discount_amount) : null,
      dueDiscount: toMoneyString(dueDiscountByDue.get(r.due_id) ?? 0),
      referenceName: refName,
      hasBillImage: Boolean(r.has_bill_image),
      billImage: r.bill_image || null,
      dueTotal: toMoneyString(r.due_total),
      dueReceived: toMoneyString(r.due_received),
      remaining: toMoneyString(remaining),
      payments: paymentsByDue.get(r.due_id) ?? priorPayment(r),
    };
  });

  const filteredItems =
    refFilter === "all"
      ? allItems
      : refFilter === "legacy"
        ? allItems.filter((item) => item.referenceName === null)
        : allItems.filter((item) => item.referenceName === refFilter);

  const totalOutstanding = filteredItems.reduce(
    (acc, item) => acc.plus(toDecimal(item.remaining)),
    new Decimal(0)
  );

  return {
    items: filteredItems,
    totalOutstanding: toMoneyString(totalOutstanding),
    totalCount: filteredItems.length,
    referenceSummaries: DUE_REFERENCES.map((reference) => {
      const bucket = refTotals.get(reference)!;
      return {
        reference,
        count: bucket.count,
        totalOutstanding: toMoneyString(bucket.total),
      };
    }),
    legacySummary: {
      count: legacyCount,
      totalOutstanding: toMoneyString(legacyTotal),
    },
  };
}

/** Money received before single payments were recorded: only its total and last date are known. */
function priorPayment(due: {
  due_date: string;
  due_received_date: string | null;
  due_received: string;
}): DuePaymentLog[] {
  if (toDecimal(due.due_received).lte(0)) return [];
  return [
    {
      id: 0,
      amount: toMoneyString(due.due_received),
      discountAmount: "0.00",
      paidDate: due.due_received_date?.trim() || due.due_date,
      paymentMethod: "cash",
      accountHolder: null,
      note: PRIOR_COLLECTION_NOTE,
    },
  ];
}

export async function getDueBillImage(db: Db, dueId: number): Promise<string | null> {
  const row = await db.get<{ bill_image: string }>("SELECT bill_image FROM app_due_meta WHERE due_id = ?", dueId);
  return row?.bill_image || null;
}

export interface DueCollectionRow {
  id: number;
  due_id: number;
  memo_id: number;
  car_name: string;
  car_reg: string;
  customer_name: string;
  reference_name: string | null;
  payment_method: string;
  account_holder: string | null;
  amount: string;
  discount_amount: string;
  paid_date: string;
  installment_no: number;
  due_total: string;
  total_due_discount: number;
  settled_so_far: number;
}

/** Every payment received on a due, with the sale it belongs to. */
export const DUE_COLLECTION_SELECT = `SELECT
  p.id,
  p.due_id,
  COALESCE(s.memo_id, 0) AS memo_id,
  COALESCE(s.car_name, '') AS car_name,
  COALESCE(s.car_reg, '') AS car_reg,
  COALESCE(s.customer_name, '') AS customer_name,
  dm.reference_name,
  COALESCE(p.payment_method, 'cash') AS payment_method,
  p.account_holder,
  CAST(p.amount AS TEXT) AS amount,
  COALESCE(p.discount_amount, '0') AS discount_amount,
  p.paid_date,
  (SELECT COUNT(*) FROM app_due_payment q WHERE q.due_id = p.due_id AND CAST(q.amount AS REAL) > 0 AND q.id <= p.id) AS installment_no,
  CAST(d.due_total AS TEXT) AS due_total,
  COALESCE((SELECT SUM(CAST(COALESCE(q.discount_amount, '0') AS REAL)) FROM app_due_payment q WHERE q.due_id = p.due_id), 0) AS total_due_discount,
  COALESCE((SELECT SUM(CAST(q.amount AS REAL) + CAST(COALESCE(q.discount_amount, '0') AS REAL)) FROM app_due_payment q WHERE q.due_id = p.due_id AND q.id <= p.id), 0) AS settled_so_far
 FROM app_due_payment p
 JOIN main_dues d ON d.due_id = p.due_id
 JOIN main_sale s ON s.sale_id = d.memo_id_id
 LEFT JOIN app_due_meta dm ON dm.due_id = d.due_id
 WHERE CAST(p.amount AS REAL) > 0`;

export function toDueCollectionItem(r: DueCollectionRow): TodayDueCollectionItem {
  const originalDueTotal = toDecimal(r.due_total).plus(toDecimal(r.total_due_discount));
  return {
    id: r.id,
    dueId: r.due_id,
    memoId: r.memo_id,
    carName: r.car_name,
    carReg: r.car_reg,
    customerMobile: r.customer_name,
    referenceName: isDueReference(r.reference_name) ? r.reference_name : null,
    paymentMethod: normalizeChannel(r.payment_method),
    accountHolder: isAccountPayHolder(r.account_holder) ? r.account_holder : null,
    amount: toMoneyString(r.amount),
    discountAmount: toMoneyString(r.discount_amount),
    paidDate: r.paid_date,
    installmentNo: Number(r.installment_no),
    dueTotal: toMoneyString(r.due_total),
    remainingAfter: toMoneyString(Decimal.max(0, subMoney(originalDueTotal, r.settled_so_far))),
  };
}

/**
 * Returns all due bills collected into Cash/bKash/Nagad/Card on a given date (or up to `endDate`)
 * so New Sale Memo and the Sales Ledger can display them alongside new counter sales for exact
 * end-of-day cash drawer reconciliation.
 */
export async function listDueCollectionsForDate(
  db: Db,
  date: string,
  endDate = date
): Promise<TodayDueCollectionsSummary> {
  const rows = await db.all<DueCollectionRow>(
    `${DUE_COLLECTION_SELECT}
     AND p.paid_date BETWEEN ? AND ?
     ORDER BY p.paid_date DESC, p.id DESC`,
    date,
    endDate
  );

  const byChannelDec: Record<DueCollectionChannel, Decimal> = {
    cash: new Decimal(0),
    bkash: new Decimal(0),
    nagad: new Decimal(0),
    card: new Decimal(0),
    account: new Decimal(0),
  };
  let total = new Decimal(0);

  const items: TodayDueCollectionItem[] = rows.map((r) => {
    const amt = toDecimal(r.amount);
    const channel = normalizeChannel(r.payment_method);
    byChannelDec[channel] = byChannelDec[channel].plus(amt);
    total = total.plus(amt);
    return toDueCollectionItem(r);
  });

  return {
    items,
    totalAmount: toMoneyString(total),
    byChannel: {
      cash: toMoneyString(byChannelDec.cash),
      bkash: toMoneyString(byChannelDec.bkash),
      nagad: toMoneyString(byChannelDec.nagad),
      card: toMoneyString(byChannelDec.card),
      account: toMoneyString(byChannelDec.account),
    },
  };
}

/**
 * Records a partial or full due collection (and/or Taka discount) into Cash / bKash / Nagad / Card / Accounts Pay.
 * Fixes Approved Issues #4 & #13:
 *  - Validates payment >= 0, discount >= 0, payment + discount > 0, and payment + discount <= remaining.
 *  - Reduces main_dues.due_total by the discount and adds the discount to app_sale_meta.discount_amount so
 *    Dashboard receivables, Monthly Statements, New Sale Memo cash drawer, and printed Invoices all reconcile.
 *  - Inserts a dedicated dated payment/discount row in app_due_payment while updating main_dues for rollback compatibility.
 */
export async function collectDuePayment(
  db: Db,
  input: {
    dueId: number;
    amount: string | number;
    discount?: string | number;
    today: string;
    paymentMethod?: DueCollectionChannel;
    /** Whose account received it; required for Accounts Pay when amount > 0. */
    accountHolder?: AccountPayHolder | null;
    note?: string;
  }
): Promise<
  | {
      ok: true;
      newReceived: string;
      newRemaining: string;
      newDueTotal: string;
      discountApplied: string;
    }
  | { ok: false; error: string }
> {
  const receiveAmt = toDecimal(input.amount).toDecimalPlaces(2);
  const discountAmt = toDecimal(input.discount ?? 0).toDecimalPlaces(2);
  if (receiveAmt.lt(0)) {
    return { ok: false, error: "Payment amount cannot be negative." };
  }
  if (discountAmt.lt(0)) {
    return { ok: false, error: "Discount cannot be negative." };
  }
  if (receiveAmt.lte(0) && discountAmt.lte(0)) {
    return { ok: false, error: "Payment amount must be greater than ৳ 0.00." };
  }
  const paymentMethod = normalizeChannel(input.paymentMethod);
  const accountHolder = receiveAmt.gt(0) && paymentMethod === "account" ? input.accountHolder : null;
  if (receiveAmt.gt(0) && paymentMethod === "account" && !isAccountPayHolder(accountHolder)) {
    return { ok: false, error: "Select whose account received payment (Rafsun, Ikti, Karim, or Hamid)." };
  }

  return runTransaction(db, async (tx) => {
    const row = await tx.get<{
      due_id: number;
      sale_id: number;
      due_date: string;
      due_received_date: string | null;
      due_total: string;
      due_received: string;
    }>(
      `SELECT due_id, memo_id_id AS sale_id, due_date, due_received_date,
              CAST(due_total AS TEXT) AS due_total,
              CAST(due_received AS TEXT) AS due_received
       FROM main_dues WHERE due_id = ?`,
      input.dueId
    );

    if (!row) {
      return { ok: false as const, error: "Due record not found." };
    }

    const total = toDecimal(row.due_total);
    const prevReceived = toDecimal(row.due_received);
    const remaining = total.minus(prevReceived).toDecimalPlaces(2);

    if (remaining.lte(0)) {
      return { ok: false as const, error: "This due is already fully collected." };
    }

    if (discountAmt.gt(remaining)) {
      return {
        ok: false as const,
        error: `Discount exceeds remaining due (৳ ${remaining.toFixed(2)}).`,
      };
    }

    if (receiveAmt.plus(discountAmt).gt(remaining)) {
      return {
        ok: false as const,
        error:
          discountAmt.gt(0)
            ? `Payment + discount exceeds remaining due (৳ ${remaining.toFixed(2)}).`
            : `Amount exceeds remaining due (৳ ${remaining.toFixed(2)}).`,
      };
    }

    // Preserve pre-migration legacy partial payments in app_due_payment before recording a new payment,
    // because getDailyDuesReceived switches from main_dues to app_due_payment once any payment row exists.
    if (prevReceived.gt(0)) {
      const existing = await tx.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM app_due_payment WHERE due_id = ?",
        input.dueId
      );
      if ((existing?.c ?? 0) === 0) {
        await tx.run(
          "INSERT INTO app_due_payment (due_id, amount, discount_amount, paid_date, payment_method, note) VALUES (?, ?, '0.00', ?, 'cash', ?)",
          input.dueId,
          toMoneyString(prevReceived),
          row.due_received_date && row.due_received_date.trim() ? row.due_received_date : row.due_date,
          PRIOR_COLLECTION_NOTE
        );
      }
    }

    const newDueTotal = total.minus(discountAmt).toDecimalPlaces(2);
    const newReceived = prevReceived.plus(receiveAmt).toDecimalPlaces(2);
    const newRemaining = newDueTotal.minus(newReceived).toDecimalPlaces(2);
    const nextReceivedDate =
      receiveAmt.gt(0) || newRemaining.lte(0) ? input.today : row.due_received_date;

    await tx.run(
      `INSERT INTO app_due_payment (due_id, amount, discount_amount, paid_date, payment_method, account_holder, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.dueId,
      toMoneyString(receiveAmt),
      toMoneyString(discountAmt),
      input.today,
      receiveAmt.gt(0) ? paymentMethod : "cash",
      accountHolder ?? null,
      input.note?.trim() ?? ""
    );

    await tx.run(
      "UPDATE main_dues SET due_total = ?, due_received = ?, due_received_date = ? WHERE due_id = ?",
      toMoneyNumber(newDueTotal),
      toMoneyNumber(newReceived),
      nextReceivedDate,
      input.dueId
    );

    if (discountAmt.gt(0)) {
      const meta = await tx.get<{ gross_total: string; discount_amount: string }>(
        "SELECT gross_total, discount_amount FROM app_sale_meta WHERE sale_id = ?",
        row.sale_id
      );
      if (meta) {
        const nextSaleDiscount = toDecimal(meta.discount_amount).plus(discountAmt).toDecimalPlaces(2);
        await tx.run(
          "UPDATE app_sale_meta SET discount_amount = ? WHERE sale_id = ?",
          toMoneyString(nextSaleDiscount),
          row.sale_id
        );
      } else {
        const sale = await tx.get<{ sale_total: string }>(
          "SELECT CAST(sale_total AS TEXT) AS sale_total FROM main_sale WHERE sale_id = ?",
          row.sale_id
        );
        if (sale) {
          const origGross = toDecimal(sale.sale_total).plus(total).toDecimalPlaces(2);
          await tx.run(
            `INSERT INTO app_sale_meta (sale_id, gross_total, discount_percent, discount_amount)
             VALUES (?, ?, '0', ?)`,
            row.sale_id,
            toMoneyString(origGross),
            toMoneyString(discountAmt)
          );
        }
      }
    }

    return {
      ok: true as const,
      newReceived: toMoneyString(newReceived),
      newRemaining: toMoneyString(newRemaining),
      newDueTotal: toMoneyString(newDueTotal),
      discountApplied: toMoneyString(discountAmt),
    };
  });
}

const BILL_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/**
 * Replaces the stored due bill proof photo for an existing due record.
 */
export async function updateDueBillImage(
  db: Db,
  input: { dueId: number; billImage: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleaned = input.billImage.trim();
  if (!cleaned || cleaned.length > 1_600_000 || !BILL_IMAGE_RE.test(cleaned)) {
    return { ok: false, error: "Please upload a valid due bill photo (JPG, PNG, or WebP)." };
  }

  const existing = await db.get<{ due_id: number }>(
    "SELECT due_id FROM app_due_meta WHERE due_id = ?",
    input.dueId
  );
  if (!existing) {
    return { ok: false, error: "Due bill record not found." };
  }

  await db.run(
    "UPDATE app_due_meta SET bill_image = ? WHERE due_id = ?",
    cleaned,
    input.dueId
  );
  return { ok: true };
}
