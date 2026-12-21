import type { DatabaseSync } from "node:sqlite";
import Decimal from "decimal.js";
import { PAGE_SIZE, type PaymentStatus } from "@/lib/constants";
import { runTransaction } from "@/lib/db";
import { addMoney, percentOf, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface SaleRowInput {
  staffId: number;
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  serviceId: number;
  grossTotal: string | number;
  discountPercent: string | number;
  amountPaid: string | number;
  paymentStatus: PaymentStatus;
}

export interface SaleMemoInput {
  saleDate: string;
  rows: SaleRowInput[];
}

export interface SaleListItem {
  saleId: number;
  memoId: number;
  saleDate: string;
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  serviceId: number | null;
  serviceName: string;
  staffId: number;
  staffName: string;
  amountPaid: string;
  grossTotal: string | null;
  discountPercent: string | null;
  paymentStatus: PaymentStatus;
}

export interface PaginatedSalesResult {
  items: SaleListItem[];
  page: number;
  totalPages: number;
  totalCount: number;
  totalAmount: string;
}

export interface ServiceSalesGroup {
  serviceName: string;
  days: Array<{ saleDate: string; total: string }>;
  serviceTotal: string;
}

export interface SalesByServiceResult {
  groups: ServiceSalesGroup[];
  grandTotal: string;
  startDate: string;
  endDate: string;
}

export interface ReturningVehicleMatch {
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  lastVisitDate: string;
}

export function getNextMemoId(db: DatabaseSync): number {
  const row = db.prepare("SELECT MAX(memo_id) AS max_id FROM main_sale").get() as {
    max_id: number | null;
  };
  return (row.max_id ?? 0) + 1;
}

export function lookupVehicleByMobile(
  db: DatabaseSync,
  mobile: string
): ReturningVehicleMatch | null {
  const clean = mobile.trim();
  if (clean.length < 7 || clean === "01") return null;
  const row = db
    .prepare(
      `SELECT customer_name, COALESCE(car_name, '') AS car_name, COALESCE(color, '') AS color,
              COALESCE(car_reg, '') AS car_reg, sale_date
       FROM main_sale
       WHERE customer_name = ? AND COALESCE(car_name, '') != ''
       ORDER BY sale_id DESC
       LIMIT 1`
    )
    .get(clean) as
    | {
        customer_name: string;
        car_name: string;
        color: string;
        car_reg: string;
        sale_date: string;
      }
    | undefined;

  if (!row) return null;
  return {
    customerMobile: row.customer_name,
    carName: row.car_name,
    color: row.color,
    carReg: row.car_reg,
    lastVisitDate: row.sale_date,
  };
}

/**
 * Computes exact discount, net payable, and due for a single sale memo row.
 */
export function computeSaleRowAmounts(row: {
  grossTotal: string | number;
  discountPercent: string | number;
  amountPaid: string | number;
}): {
  grossTotal: Decimal;
  discountPercent: Decimal;
  discountAmount: Decimal;
  netPayable: Decimal;
  amountPaid: Decimal;
  dueAmount: Decimal;
} {
  const gross = Decimal.max(0, toDecimal(row.grossTotal).toDecimalPlaces(2));
  const discPct = Decimal.min(100, Decimal.max(0, toDecimal(row.discountPercent).toDecimalPlaces(2)));
  const discAmt = percentOf(gross, discPct);
  const netPayable = Decimal.max(0, gross.minus(discAmt).toDecimalPlaces(2));
  const paid = Decimal.max(0, toDecimal(row.amountPaid).toDecimalPlaces(2));
  const due = Decimal.max(0, netPayable.minus(paid).toDecimalPlaces(2));
  return {
    grossTotal: gross,
    discountPercent: discPct,
    discountAmount: discAmt,
    netPayable,
    amountPaid: paid,
    dueAmount: due,
  };
}

/**
 * Saves a multi-row sale memo atomically.
 * Fixes Approved Issues #1 & #3:
 *  - Never overwrites an older sale's due using memo_id as sale_id.
 *  - Stores exact discount metadata in app_sale_meta and records a due row
 *    for every row whose net payable exceeds the amount paid (including discounted
 *    unpaid rows and partial payments on cash/bKash/Nagad/card).
 */
export function createSaleMemo(
  db: DatabaseSync,
  input: SaleMemoInput
): { memoId: number; saleIds: number[]; dueIds: number[]; grandPaid: string; grandDue: string } {
  if (input.rows.length === 0) {
    throw new Error("At least one service row is required to save a memo.");
  }

  return runTransaction(db, () => {
    const memoId = getNextMemoId(db);
    const saleIds: number[] = [];
    const dueIds: number[] = [];
    let grandPaid = new Decimal(0);
    let grandDue = new Decimal(0);

    const insertSale = db.prepare(
      `INSERT INTO main_sale
         (memo_id, sale_date, customer_name, car_name, color, car_reg, service_id, qty, stuff_id, sale_total, payment_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    );

    const insertMeta = db.prepare(
      `INSERT INTO app_sale_meta (sale_id, gross_total, discount_percent, discount_amount)
       VALUES (?, ?, ?, ?)`
    );

    const insertDue = db.prepare(
      `INSERT INTO main_dues (due_date, due_received_date, memo_id_id, due_total, due_received)
       VALUES (?, NULL, ?, ?, 0)`
    );

    for (const row of input.rows) {
      const calc = computeSaleRowAmounts(row);

      const saleInfo = insertSale.run(
        memoId,
        input.saleDate,
        row.customerMobile.trim(),
        row.carName.trim(),
        row.color.trim(),
        row.carReg.trim(),
        row.serviceId,
        row.staffId,
        toMoneyNumber(calc.amountPaid),
        row.paymentStatus
      );
      const saleId = Number(saleInfo.lastInsertRowid);
      saleIds.push(saleId);

      insertMeta.run(
        saleId,
        toMoneyString(calc.grossTotal),
        toMoneyString(calc.discountPercent),
        toMoneyString(calc.discountAmount)
      );

      grandPaid = grandPaid.plus(calc.amountPaid);

      if (calc.dueAmount.greaterThan(0)) {
        const dueInfo = insertDue.run(input.saleDate, saleId, toMoneyNumber(calc.dueAmount));
        dueIds.push(Number(dueInfo.lastInsertRowid));
        grandDue = grandDue.plus(calc.dueAmount);
      }
    }

    return {
      memoId,
      saleIds,
      dueIds,
      grandPaid: toMoneyString(grandPaid),
      grandDue: toMoneyString(grandDue),
    };
  });
}

function mapSaleRows(
  rows: Array<{
    sale_id: number;
    memo_id: number | null;
    sale_date: string;
    customer_name: string | null;
    car_name: string | null;
    color: string | null;
    car_reg: string | null;
    service_id: number | null;
    service_name: string | null;
    stuff_id: number;
    stuff_name: string | null;
    sale_total: string;
    gross_total: string | null;
    discount_percent: string | null;
    payment_status: string;
  }>
): SaleListItem[] {
  return rows.map((r) => ({
    saleId: r.sale_id,
    memoId: r.memo_id ?? 0,
    saleDate: r.sale_date,
    customerMobile: r.customer_name ?? "",
    carName: r.car_name ?? "",
    color: r.color ?? "",
    carReg: r.car_reg ?? "",
    serviceId: r.service_id,
    serviceName: r.service_name ?? "—",
    staffId: r.stuff_id,
    staffName: r.stuff_name ?? "—",
    amountPaid: toMoneyString(r.sale_total),
    grossTotal: r.gross_total ? toMoneyString(r.gross_total) : null,
    discountPercent: r.discount_percent ? toMoneyString(r.discount_percent) : null,
    paymentStatus: (r.payment_status || "unpaid") as PaymentStatus,
  }));
}

export function listSalesToday(db: DatabaseSync, today: string, page = 1): PaginatedSalesResult {
  const safePage = Math.max(1, Math.floor(page));
  const summary = db
    .prepare(
      "SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total FROM main_sale WHERE sale_date = ?"
    )
    .get(today) as { c: number; total: number | string };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const clampedPage = Math.min(safePage, totalPages);
  const offset = (clampedPage - 1) * PAGE_SIZE;

  const rows = db
    .prepare(
      `SELECT
         s.sale_id, s.memo_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
         s.service_id, sv.service_name, s.stuff_id, st.stuff_name,
         CAST(s.sale_total AS TEXT) AS sale_total,
         m.gross_total, m.discount_percent, s.payment_status
       FROM main_sale s
       LEFT JOIN main_service sv ON sv.service_id = s.service_id
       LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
       LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
       WHERE s.sale_date = ?
       ORDER BY s.memo_id DESC, s.sale_id DESC
       LIMIT ? OFFSET ?`
    )
    .all(today, PAGE_SIZE, offset) as Parameters<typeof mapSaleRows>[0];

  return {
    items: mapSaleRows(rows),
    page: clampedPage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function listSalesRange(
  db: DatabaseSync,
  options: { startDate: string; endDate: string; page?: number; allRows?: boolean }
): PaginatedSalesResult {
  const summary = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total
       FROM main_sale
       WHERE sale_date BETWEEN ? AND ?`
    )
    .get(options.startDate, options.endDate) as { c: number; total: number | string };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const limitClause = options.allRows ? "" : "LIMIT ? OFFSET ?";
  const params = options.allRows
    ? [options.startDate, options.endDate]
    : [options.startDate, options.endDate, PAGE_SIZE, offset];

  const rows = db
    .prepare(
      `SELECT
         s.sale_id, s.memo_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
         s.service_id, sv.service_name, s.stuff_id, st.stuff_name,
         CAST(s.sale_total AS TEXT) AS sale_total,
         m.gross_total, m.discount_percent, s.payment_status
       FROM main_sale s
       LEFT JOIN main_service sv ON sv.service_id = s.service_id
       LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
       LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
       WHERE s.sale_date BETWEEN ? AND ?
       ORDER BY s.memo_id DESC, s.sale_id DESC
       ${limitClause}`
    )
    .all(...params) as Parameters<typeof mapSaleRows>[0];

  return {
    items: mapSaleRows(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function listSalesAll(
  db: DatabaseSync,
  options: { mobile?: string; registration?: string; page?: number }
): PaginatedSalesResult {
  const mobile = options.mobile?.trim() ?? "";
  const reg = options.registration?.trim() ?? "";

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total
       FROM main_sale
       WHERE (? = '' OR COALESCE(customer_name, '') LIKE '%' || ? || '%')
         AND (? = '' OR COALESCE(car_reg, '') LIKE '%' || ? || '%')`
    )
    .get(mobile, mobile, reg, reg) as { c: number; total: number | string };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = db
    .prepare(
      `SELECT
         s.sale_id, s.memo_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
         s.service_id, sv.service_name, s.stuff_id, st.stuff_name,
         CAST(s.sale_total AS TEXT) AS sale_total,
         m.gross_total, m.discount_percent, s.payment_status
       FROM main_sale s
       LEFT JOIN main_service sv ON sv.service_id = s.service_id
       LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
       LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
       WHERE (? = '' OR COALESCE(s.customer_name, '') LIKE '%' || ? || '%')
         AND (? = '' OR COALESCE(s.car_reg, '') LIKE '%' || ? || '%')
       ORDER BY s.memo_id DESC, s.sale_id DESC
       LIMIT ? OFFSET ?`
    )
    .all(mobile, mobile, reg, reg, PAGE_SIZE, offset) as Parameters<typeof mapSaleRows>[0];

  return {
    items: mapSaleRows(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function listSalesByService(
  db: DatabaseSync,
  options: { startDate: string; endDate: string }
): SalesByServiceResult {
  const rows = db
    .prepare(
      `SELECT
         COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
         s.sale_date,
         SUM(s.sale_total) AS day_total
       FROM main_sale s
       LEFT JOIN main_service sv ON sv.service_id = s.service_id
       WHERE s.sale_date BETWEEN ? AND ?
       GROUP BY sv.service_name, s.sale_date
       ORDER BY sv.service_name ASC, s.sale_date ASC`
    )
    .all(options.startDate, options.endDate) as Array<{
    service_name: string;
    sale_date: string;
    day_total: number | string;
  }>;

  const map = new Map<string, Array<{ saleDate: string; total: string }>>();
  let grandTotal = new Decimal(0);

  for (const r of rows) {
    const dayDec = toDecimal(r.day_total);
    grandTotal = grandTotal.plus(dayDec);
    const list = map.get(r.service_name) ?? [];
    list.push({ saleDate: r.sale_date, total: toMoneyString(dayDec) });
    map.set(r.service_name, list);
  }

  const groups: ServiceSalesGroup[] = Array.from(map.entries()).map(([serviceName, days]) => {
    const serviceTotal = addMoney(...days.map((d) => d.total));
    return {
      serviceName,
      days,
      serviceTotal: toMoneyString(serviceTotal),
    };
  });

  groups.sort((a, b) => toDecimal(b.serviceTotal).comparedTo(toDecimal(a.serviceTotal)));

  return {
    groups,
    grandTotal: toMoneyString(grandTotal),
    startDate: options.startDate,
    endDate: options.endDate,
  };
}

export function deleteSale(db: DatabaseSync, saleId: number): void {
  runTransaction(db, () => {
    db.prepare("DELETE FROM main_dues WHERE memo_id_id = ?").run(saleId);
    db.prepare("DELETE FROM app_sale_meta WHERE sale_id = ?").run(saleId);
    db.prepare("DELETE FROM main_sale WHERE sale_id = ?").run(saleId);
  });
}
