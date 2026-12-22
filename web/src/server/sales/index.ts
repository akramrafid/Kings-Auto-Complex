import Decimal from "decimal.js";
import { PAGE_SIZE, type PaymentStatus } from "@/lib/constants";
import { runTransaction, type Db, type DbExecutor } from "@/lib/db";
import { addMoney, percentOf, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface SaleRowInput {
  staffId: number;
  /** Optional full list of assigned staff (primary + co-staff) for a single service row. */
  staffIds?: number[];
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
  staffIds: number[];
  staffNames: string[];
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

interface RawSaleRow {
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
}

export async function getNextMemoId(db: DbExecutor): Promise<number> {
  const row = await db.get<{ max_id: number | null }>("SELECT MAX(memo_id) AS max_id FROM main_sale");
  return (row?.max_id ?? 0) + 1;
}

export async function lookupVehicleByMobile(
  db: Db,
  mobile: string
): Promise<ReturningVehicleMatch | null> {
  const clean = mobile.trim();
  if (clean.length < 7 || clean === "01") return null;
  const row = await db.get<{
    customer_name: string;
    car_name: string;
    color: string;
    car_reg: string;
    sale_date: string;
  }>(
    `SELECT customer_name, COALESCE(car_name, '') AS car_name, COALESCE(color, '') AS color,
            COALESCE(car_reg, '') AS car_reg, sale_date
     FROM main_sale
     WHERE customer_name = ? AND COALESCE(car_name, '') != ''
     ORDER BY sale_id DESC
     LIMIT 1`,
    clean
  );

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
export async function createSaleMemo(
  db: Db,
  input: SaleMemoInput
): Promise<{ memoId: number; saleIds: number[]; dueIds: number[]; grandPaid: string; grandDue: string }> {
  if (input.rows.length === 0) {
    throw new Error("At least one service row is required to save a memo.");
  }

  return runTransaction(db, async (tx) => {
    const memoId = await getNextMemoId(tx);
    const amounts = input.rows.map(computeSaleRowAmounts);
    const resolvedStaffList = input.rows.map((row) => {
      const raw = row.staffIds && row.staffIds.length > 0 ? row.staffIds : [row.staffId];
      const unique = Array.from(new Set(raw.filter((id) => Number.isInteger(id) && id > 0)));
      if (unique.length === 0) {
        throw new Error("Select at least one staff member for each row.");
      }
      return unique;
    });

    const sales = await tx.batch(
      input.rows.map((row, i) => ({
        sql: `INSERT INTO main_sale
                (memo_id, sale_date, customer_name, car_name, color, car_reg, service_id, qty, stuff_id, sale_total, payment_status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        args: [
          memoId,
          input.saleDate,
          row.customerMobile.trim(),
          row.carName.trim(),
          row.color.trim(),
          row.carReg.trim(),
          row.serviceId,
          resolvedStaffList[i]![0]!,
          toMoneyNumber(amounts[i]!.amountPaid),
          row.paymentStatus,
        ],
      }))
    );
    const lines = sales.map((sale, i) => ({
      saleId: sale.lastInsertRowid,
      staffIds: resolvedStaffList[i]!,
      ...amounts[i]!,
    }));

    await tx.batch(
      lines.map((line) => ({
        sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_percent, discount_amount)
              VALUES (?, ?, ?, ?)`,
        args: [line.saleId, toMoneyString(line.grossTotal), toMoneyString(line.discountPercent), toMoneyString(line.discountAmount)],
      }))
    );

    // Persist multi-staff assignments in app_sale_staff while main_sale.stuff_id holds the primary staff
    const extraStaffStmts = lines.flatMap((line) =>
      line.staffIds.length > 1
        ? line.staffIds.map((staffId, sortOrder) => ({
            sql: `INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order)
                  VALUES (?, ?, ?)`,
            args: [line.saleId, staffId, sortOrder],
          }))
        : []
    );
    if (extraStaffStmts.length > 0) {
      await tx.batch(extraStaffStmts);
    }

    const owing = lines.filter((line) => line.dueAmount.greaterThan(0));
    const dues = owing.length
      ? await tx.batch(
          owing.map((line) => ({
            sql: `INSERT INTO main_dues (due_date, due_received_date, memo_id_id, due_total, due_received)
                  VALUES (?, NULL, ?, ?, 0)`,
            args: [input.saleDate, line.saleId, toMoneyNumber(line.dueAmount)],
          }))
        )
      : [];

    return {
      memoId,
      saleIds: lines.map((line) => line.saleId),
      dueIds: dues.map((due) => due.lastInsertRowid),
      grandPaid: toMoneyString(addMoney(...lines.map((line) => line.amountPaid))),
      grandDue: toMoneyString(addMoney(...owing.map((line) => line.dueAmount))),
    };
  });
}

async function hydrateSaleRows(db: Db, rows: RawSaleRow[]): Promise<SaleListItem[]> {
  if (rows.length === 0) return [];

  const staffMap = new Map<number, Array<{ id: number; name: string }>>();
  const saleIds = rows.map((r) => r.sale_id);
  const CHUNK_SIZE = 500;
  for (let i = 0; i < saleIds.length; i += CHUNK_SIZE) {
    const chunk = saleIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const links = await db.all<{ sale_id: number; stuff_id: number; stuff_name: string }>(
      `SELECT ass.sale_id, ass.stuff_id, COALESCE(st.stuff_name, '—') AS stuff_name
       FROM app_sale_staff ass
       LEFT JOIN main_stuff st ON st.stuff_id = ass.stuff_id
       WHERE ass.sale_id IN (${placeholders})
       ORDER BY ass.sort_order ASC, ass.stuff_id ASC`,
      ...chunk
    );
    for (const l of links) {
      const list = staffMap.get(l.sale_id) ?? [];
      list.push({ id: l.stuff_id, name: l.stuff_name });
      staffMap.set(l.sale_id, list);
    }
  }

  return rows.map((r) => {
    const linked = staffMap.get(r.sale_id);
    const primaryName = r.stuff_name ?? "—";
    const staffIds = linked && linked.length > 0 ? linked.map((l) => l.id) : [r.stuff_id];
    const staffNames = linked && linked.length > 0 ? linked.map((l) => l.name) : [primaryName];
    return {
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
      staffName: staffNames.join(", "),
      staffIds,
      staffNames,
      amountPaid: toMoneyString(r.sale_total),
      grossTotal: r.gross_total ? toMoneyString(r.gross_total) : null,
      discountPercent: r.discount_percent ? toMoneyString(r.discount_percent) : null,
      paymentStatus: (r.payment_status || "unpaid") as PaymentStatus,
    };
  });
}

export async function listSalesToday(
  db: Db,
  today: string,
  page = 1
): Promise<PaginatedSalesResult> {
  const safePage = Math.max(1, Math.floor(page));
  const rowSql = `SELECT
       s.sale_id, s.memo_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
       s.service_id, sv.service_name, s.stuff_id, st.stuff_name,
       CAST(s.sale_total AS TEXT) AS sale_total,
       m.gross_total, m.discount_percent, s.payment_status
     FROM main_sale s
     LEFT JOIN main_service sv ON sv.service_id = s.service_id
     LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
     LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
     WHERE s.sale_date = ?
     ORDER BY s.memo_id DESC, s.sale_id ASC
     LIMIT ? OFFSET ?`;

  // Fast 1-RTT path for page 1 (covers 95% of Sales Ledger loads)
  if (safePage === 1) {
    const [summaryRows, rawRows] = await db.batchRead([
      {
        sql: "SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total FROM main_sale WHERE sale_date = ?",
        args: [today],
      },
      { sql: rowSql, args: [today, PAGE_SIZE, 0] },
    ]);
    const summary = (summaryRows?.[0] as { c: number; total: number | string } | undefined) ?? { c: 0, total: 0 };
    const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
    return {
      items: await hydrateSaleRows(db, (rawRows ?? []) as unknown as RawSaleRow[]),
      page: 1,
      totalPages,
      totalCount: summary.c,
      totalAmount: toMoneyString(summary.total),
    };
  }

  const summary = (await db.get<{ c: number; total: number | string }>(
    "SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total FROM main_sale WHERE sale_date = ?",
    today
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const clampedPage = Math.min(safePage, totalPages);
  const offset = (clampedPage - 1) * PAGE_SIZE;

  const rows = await db.all<RawSaleRow>(rowSql, today, PAGE_SIZE, offset);

  return {
    items: await hydrateSaleRows(db, rows),
    page: clampedPage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function listSalesRange(
  db: Db,
  options: { startDate: string; endDate: string; page?: number; allRows?: boolean }
): Promise<PaginatedSalesResult> {
  const summary = (await db.get<{ c: number; total: number | string }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total
     FROM main_sale
     WHERE sale_date BETWEEN ? AND ?`,
    options.startDate,
    options.endDate
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const limitClause = options.allRows ? "" : "LIMIT ? OFFSET ?";
  const params = options.allRows
    ? [options.startDate, options.endDate]
    : [options.startDate, options.endDate, PAGE_SIZE, offset];

  const rows = await db.all<RawSaleRow>(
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
     ORDER BY s.memo_id DESC, s.sale_id ASC
     ${limitClause}`,
    ...params
  );

  return {
    items: await hydrateSaleRows(db, rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function listSalesAll(
  db: Db,
  options: { mobile?: string; registration?: string; page?: number }
): Promise<PaginatedSalesResult> {
  const mobile = options.mobile?.trim() ?? "";
  const reg = options.registration?.trim() ?? "";

  const summary = (await db.get<{ c: number; total: number | string }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total
     FROM main_sale
     WHERE (? = '' OR COALESCE(customer_name, '') LIKE '%' || ? || '%')
       AND (? = '' OR COALESCE(car_reg, '') LIKE '%' || ? || '%')`,
    mobile,
    mobile,
    reg,
    reg
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = await db.all<RawSaleRow>(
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
     ORDER BY s.memo_id DESC, s.sale_id ASC
     LIMIT ? OFFSET ?`,
    mobile,
    mobile,
    reg,
    reg,
    PAGE_SIZE,
    offset
  );

  return {
    items: await hydrateSaleRows(db, rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function listSalesByService(
  db: Db,
  options: { startDate: string; endDate: string }
): Promise<SalesByServiceResult> {
  const rows = await db.all<{
    service_name: string;
    sale_date: string;
    sale_total: string;
  }>(
    `SELECT
       COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
       s.sale_date,
       CAST(s.sale_total AS TEXT) AS sale_total
     FROM main_sale s
     LEFT JOIN main_service sv ON sv.service_id = s.service_id
     WHERE s.sale_date BETWEEN ? AND ?
     ORDER BY COALESCE(sv.service_name, 'Unassigned Service') ASC, s.sale_date ASC`,
    options.startDate,
    options.endDate
  );

  // Aggregate per service and calendar date using exact Decimal.js arithmetic
  // (avoids SQLite IEEE-754 float drift and guarantees unique saleDate keys per group).
  const map = new Map<string, Map<string, Decimal>>();
  let grandTotal = new Decimal(0);

  for (const r of rows) {
    const val = toDecimal(r.sale_total);
    grandTotal = grandTotal.plus(val);
    let dayMap = map.get(r.service_name);
    if (!dayMap) {
      dayMap = new Map<string, Decimal>();
      map.set(r.service_name, dayMap);
    }
    const prev = dayMap.get(r.sale_date) ?? new Decimal(0);
    dayMap.set(r.sale_date, prev.plus(val));
  }

  const groups: ServiceSalesGroup[] = Array.from(map.entries()).map(([serviceName, dayMap]) => {
    const days = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([saleDate, totalDec]) => ({
        saleDate,
        total: toMoneyString(totalDec),
      }));
    const serviceTotal = addMoney(...days.map((d) => d.total));
    return {
      serviceName,
      days,
      serviceTotal: toMoneyString(serviceTotal),
    };
  });

  groups.sort(
    (a, b) =>
      toDecimal(b.serviceTotal).comparedTo(toDecimal(a.serviceTotal)) ||
      a.serviceName.localeCompare(b.serviceName)
  );

  return {
    groups,
    grandTotal: toMoneyString(grandTotal),
    startDate: options.startDate,
    endDate: options.endDate,
  };
}

export async function deleteSale(db: Db, saleId: number): Promise<void> {
  await runTransaction(db, async (tx) => {
    await tx.batch([
      {
        sql: "DELETE FROM app_due_payment WHERE due_id IN (SELECT due_id FROM main_dues WHERE memo_id_id = ?)",
        args: [saleId],
      },
      { sql: "DELETE FROM main_dues WHERE memo_id_id = ?", args: [saleId] },
      { sql: "DELETE FROM app_sale_staff WHERE sale_id = ?", args: [saleId] },
      { sql: "DELETE FROM app_sale_meta WHERE sale_id = ?", args: [saleId] },
      { sql: "DELETE FROM main_sale WHERE sale_id = ?", args: [saleId] },
    ]);
  });
}
