import { DUE_BILL_IMAGE_RE as BILL_IMAGE_RE } from "@/lib/counter-sheet";
import Decimal from "decimal.js";
import {
  isAccountPayHolder,
  isDueReference,
  PAGE_SIZE,
  type AccountPayHolder,
  type DueReference,
  type PaymentStatus,
} from "@/lib/constants";
import { nowTimeInDhaka, todayInDhaka } from "@/lib/dates";
import { runTransaction, type Db, type DbExecutor } from "@/lib/db";
import { addMoney, percentOf, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";
import { colorFields } from "@/lib/counter-sheet";
import { rememberCarNames } from "@/server/catalog";
import { claimSheetRows, deleteLiveSheetRow, linkSheetRow, liveIdOfSheetRow, type SheetRef } from "@/server/sheets";


export interface SaleRowInput extends SheetRef {
  staffId: number;
  /** Optional full list of assigned staff (primary + co-staff) for a single vehicle row. */
  staffIds?: number[];
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  serviceId: number;
  /** Optional full list of services (primary + additional) performed on this vehicle row. */
  serviceIds?: number[];
  /** Prices agreed for this car only, by service id. Other services take their list price. */
  serviceRates?: Record<string, string | number>;
  grossTotal: string | number;
  discountAmount: string | number;
  amountPaid: string | number;
  paymentStatus: PaymentStatus;
  /** Authorized account holder (Rafsun, Ikti, Karim, Hamid) required when paymentStatus === "account". */
  accountHolder?: AccountPayHolder | null;
  /** Authorized reference (Rafsun, Hamid, Ikti, Karim) required when paymentStatus === "due". */
  dueReference?: DueReference | null;
  /** Uploaded signed due bill photo data URL required when paymentStatus === "due". */
  dueBillImage?: string | null;
  /** Existing main_sale.sale_id when this row was already live-counted during the day. */
  existingSaleId?: number | null;
}

export interface SaleMemoInput {
  saleDate: string;
  /** Legacy single open memo_id locked by earlier live-counted rows. */
  existingMemoId?: number | null;
  /** All open counter memo_ids locked by live-counted rows on the daily counter sheet. */
  openMemoIds?: number[];
  /** Rows left empty on the shared sheet: taken off it, not saved as sales. */
  emptyRows?: SheetRef[];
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
  serviceIds: number[];
  serviceNames: string[];
  serviceCharges?: string[];
  staffId: number;
  staffName: string;
  staffIds: number[];
  staffNames: string[];
  amountPaid: string;
  grossTotal: string | null;
  discountAmount: string | null;
  paymentStatus: PaymentStatus;
  accountHolder: AccountPayHolder | null;
  dueReference?: DueReference | null;
  dueTotal?: string | null;
  /** Collected on the Dues page since the sale. */
  dueReceived?: string | null;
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
  discount_amount: string | null;
  payment_status: string;
  account_holder: string | null;
}

export async function getNextMemoId(db: DbExecutor): Promise<number> {
  const row = await db.get<{ max_id: number | null }>("SELECT MAX(memo_id) AS max_id FROM main_sale");
  return (row?.max_id ?? 0) + 1;
}

export async function listRecentSaleIds(db: Db, limit = 300): Promise<number[]> {
  const rows = await db.all<{ sale_id: number }>(
    "SELECT sale_id FROM main_sale ORDER BY sale_id DESC LIMIT ?",
    limit
  );
  return rows.map((r) => r.sale_id);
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
  discountAmount: string | number;
  amountPaid: string | number;
}): {
  grossTotal: Decimal;
  discountAmount: Decimal;
  netPayable: Decimal;
  amountPaid: Decimal;
  dueAmount: Decimal;
} {
  const gross = Decimal.max(0, toDecimal(row.grossTotal).toDecimalPlaces(2));
  const discAmt = toDecimal(row.discountAmount).toDecimalPlaces(2);
  if (discAmt.lt(0) || discAmt.gt(gross)) {
    throw new Error("Discount can't be less than ৳ 0 or more than the row's total.");
  }
  const netPayable = Decimal.max(0, gross.minus(discAmt).toDecimalPlaces(2));
  const paid = Decimal.max(0, toDecimal(row.amountPaid).toDecimalPlaces(2));
  const due = Decimal.max(0, netPayable.minus(paid).toDecimalPlaces(2));
  return {
    grossTotal: gross,
    discountAmount: discAmt,
    netPayable,
    amountPaid: paid,
    dueAmount: due,
  };
}

function normalizePositiveIds(primary: number, list: number[] | undefined, errMsg: string): number[] {
  const raw = list && list.length > 0 ? list : [primary];
  const unique = Array.from(new Set(raw.filter((id) => Number.isInteger(id) && id > 0)));
  if (unique.length === 0) {
    throw new Error(errMsg);
  }
  return unique;
}

async function fetchServiceChargeMap(tx: DbExecutor, serviceLists: number[][]): Promise<Map<number, string>> {
  const multiServiceIds = Array.from(
    new Set(serviceLists.filter((list) => list.length > 1).flat())
  );
  const serviceChargeMap = new Map<number, string>();
  if (multiServiceIds.length > 0) {
    const placeholders = multiServiceIds.map(() => "?").join(", ");
    const svcRows = await tx.all<{ service_id: number; service_charge: string }>(
      `SELECT service_id, CAST(service_charge AS TEXT) AS service_charge
       FROM main_service
       WHERE service_id IN (${placeholders})`,
      ...multiServiceIds
    );
    for (const s of svcRows) {
      serviceChargeMap.set(s.service_id, toMoneyString(s.service_charge));
    }
  }
  return serviceChargeMap;
}

const lineCharge = (row: SaleRowInput, serviceId: number, listPrices: Map<number, string>): string =>
  toMoneyString(row.serviceRates?.[serviceId] ?? listPrices.get(serviceId) ?? "0");

async function syncSingleSaleDue(
  tx: DbExecutor,
  saleId: number,
  saleDate: string,
  dueAmount: Decimal,
  dueMeta?: { referenceName: DueReference; billImage: string } | null
): Promise<number | null> {
  const existing = await tx.get<{ due_id: number; due_received: number | string }>(
    "SELECT due_id, due_received FROM main_dues WHERE memo_id_id = ? LIMIT 1",
    saleId
  );
  if (existing && dueAmount.lessThan(toDecimal(existing.due_received))) {
    throw new Error(
      `৳ ${toMoneyString(existing.due_received)} of this bill's due is already collected on the Dues page, so its due can't go below that.`
    );
  }

  if (dueAmount.greaterThan(0)) {
    let dueId: number;
    if (existing) {
      await tx.run(
        "UPDATE main_dues SET due_date = ?, due_total = ? WHERE due_id = ?",
        saleDate,
        toMoneyNumber(dueAmount),
        existing.due_id
      );
      dueId = existing.due_id;
    } else {
      const inserted = await tx.run(
        `INSERT INTO main_dues (due_date, due_received_date, memo_id_id, due_total, due_received)
         VALUES (?, NULL, ?, ?, 0)`,
        saleDate,
        saleId,
        toMoneyNumber(dueAmount)
      );
      dueId = inserted.lastInsertRowid;
    }

    if (dueMeta) {
      await tx.run(
        `INSERT INTO app_due_meta (due_id, reference_name, bill_image)
         VALUES (?, ?, ?)
         ON CONFLICT(due_id) DO UPDATE SET
           reference_name = excluded.reference_name,
           bill_image = excluded.bill_image`,
        dueId,
        dueMeta.referenceName,
        dueMeta.billImage
      );
    }
    return dueId;
  }

  if (existing && toDecimal(existing.due_received).lte(0)) {
    await tx.batch([
      { sql: "DELETE FROM app_due_meta WHERE due_id = ?", args: [existing.due_id] },
      { sql: "DELETE FROM app_due_payment WHERE due_id = ?", args: [existing.due_id] },
      { sql: "DELETE FROM main_dues WHERE due_id = ?", args: [existing.due_id] },
    ]);
  }
  return null;
}

function resolveDueMeta(
  row: SaleRowInput
): { referenceName: DueReference; billImage: string } | null {
  if (row.paymentStatus !== "due") return null;
  if (!isDueReference(row.dueReference)) {
    throw new Error("Select an authorized Reference (Rafsun, Hamid, Ikti, or Karim) for Due rows.");
  }
  const img = typeof row.dueBillImage === "string" ? row.dueBillImage.trim() : "";
  if (!BILL_IMAGE_RE.test(img)) {
    throw new Error("Upload the signed Due bill (a photo or a PDF) before saving.");
  }
  return { referenceName: row.dueReference, billImage: img };
}

function resolveAccountHolder(row: SaleRowInput): AccountPayHolder | null {
  if (row.paymentStatus !== "account") return null;
  if (!isAccountPayHolder(row.accountHolder)) {
    throw new Error("Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).");
  }
  return row.accountHolder;
}

/**
 * Live-saves or updates a single PAID counter row in real time so Dashboard,
 * Sales Ledger, By Service, and Reports reflect paid sales immediately while
 * the counter sheet stays open until end-of-day Confirm & Save.
 */
export async function upsertLiveSaleRow(
  db: Db,
  input: SheetRef & {
    saleDate: string;
    memoId?: number | null;
    saleId?: number | null;
    row: SaleRowInput;
  }
): Promise<{
  memoId: number;
  saleId: number;
  amountPaid: string;
  dueAmount: string;
  nextMemoId: number;
  sheetRev: number | null;
}> {
  if (input.row.paymentStatus === "unpaid" || input.row.paymentStatus === "due") {
    throw new Error("Only paid rows (Cash, bKash, Nagad, Card, or Accounts Pay) can be counted live.");
  }
  const accountHolder = resolveAccountHolder(input.row);

  return runTransaction(db, async (tx) => {
    const amounts = computeSaleRowAmounts(input.row);
    const staffIds = normalizePositiveIds(
      input.row.staffId,
      input.row.staffIds,
      "Select at least one staff member for each row."
    );
    const serviceIds = normalizePositiveIds(
      input.row.serviceId,
      input.row.serviceIds,
      "Select at least one service for each row."
    );
    const serviceChargeMap = await fetchServiceChargeMap(tx, [serviceIds]);

    const liveId = input.sheetKey ? await liveIdOfSheetRow(tx, "sales", input) : input.saleId;
    const existingRow =
      liveId && Number.isInteger(liveId) && liveId > 0
        ? await tx.get<{ sale_id: number; memo_id: number | null }>(
            "SELECT sale_id, memo_id FROM main_sale WHERE sale_id = ?",
            liveId
          )
        : undefined;

    // 1 specific memo number = 1 specific sale row:
    // keep the existing row's memo_id on update, or allocate a brand-new unique memo_id on insert.
    const memoId =
      existingRow?.memo_id && existingRow.memo_id > 0
        ? existingRow.memo_id
        : await getNextMemoId(tx);

    let saleId: number;
    if (existingRow) {
      saleId = existingRow.sale_id;
      await tx.batch([
        {
          sql: `UPDATE main_sale
                SET memo_id = ?, sale_date = ?, customer_name = ?, car_name = ?, color = ?,
                    car_reg = ?, service_id = ?, stuff_id = ?, sale_total = ?, payment_status = ?
                WHERE sale_id = ?`,
          args: [
            memoId,
            input.saleDate,
            input.row.customerMobile.trim(),
            input.row.carName.trim(),
            input.row.color.trim(),
            input.row.carReg.trim(),
            serviceIds[0]!,
            staffIds[0]!,
            toMoneyNumber(amounts.amountPaid),
            input.row.paymentStatus,
            saleId,
          ],
        },
        {
          sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(sale_id) DO UPDATE SET
                  gross_total = excluded.gross_total,
                  discount_percent = '0',
                  discount_amount = excluded.discount_amount,
                  account_holder = excluded.account_holder`,
          args: [
            saleId,
            toMoneyString(amounts.grossTotal),
            toMoneyString(amounts.discountAmount),
            accountHolder,
          ],
        },
        { sql: "DELETE FROM app_sale_staff WHERE sale_id = ?", args: [saleId] },
        { sql: "DELETE FROM app_sale_service WHERE sale_id = ?", args: [saleId] },
        ...(staffIds.length > 1
          ? staffIds.map((staffId, sortOrder) => ({
              sql: "INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order) VALUES (?, ?, ?)",
              args: [saleId, staffId, sortOrder],
            }))
          : []),
        ...(serviceIds.length > 1
          ? serviceIds.map((serviceId, sortOrder) => ({
              sql: "INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order) VALUES (?, ?, ?, ?)",
              args: [saleId, serviceId, lineCharge(input.row, serviceId, serviceChargeMap), sortOrder],
            }))
          : []),
      ]);
    } else {
      const inserted = await tx.run(
        `INSERT INTO main_sale
           (memo_id, sale_date, customer_name, car_name, color, car_reg, service_id, qty, stuff_id, sale_total, payment_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        memoId,
        input.saleDate,
        input.row.customerMobile.trim(),
        input.row.carName.trim(),
        input.row.color.trim(),
        input.row.carReg.trim(),
        serviceIds[0]!,
        staffIds[0]!,
        toMoneyNumber(amounts.amountPaid),
        input.row.paymentStatus
      );
      saleId = inserted.lastInsertRowid;
      await tx.batch([
        {
          sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder)
                VALUES (?, ?, ?, ?)`,
          args: [
            saleId,
            toMoneyString(amounts.grossTotal),
            toMoneyString(amounts.discountAmount),
            accountHolder,
          ],
        },
        ...(staffIds.length > 1
          ? staffIds.map((staffId, sortOrder) => ({
              sql: "INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order) VALUES (?, ?, ?)",
              args: [saleId, staffId, sortOrder],
            }))
          : []),
        ...(serviceIds.length > 1
          ? serviceIds.map((serviceId, sortOrder) => ({
              sql: "INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order) VALUES (?, ?, ?, ?)",
              args: [saleId, serviceId, lineCharge(input.row, serviceId, serviceChargeMap), sortOrder],
            }))
          : []),
      ]);
    }

    await syncSingleSaleDue(tx, saleId, input.saleDate, amounts.dueAmount);
    await tx.run(
      `INSERT INTO app_open_counter (memo_id, sale_date, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(memo_id) DO UPDATE SET
         sale_date = excluded.sale_date,
         updated_at = datetime('now')`,
      memoId,
      input.saleDate
    );

    const sheetRev =
      input.sheetKey && saleId !== liveId
        ? await linkSheetRow(tx, "sales", input.sheetKey, saleId)
        : (input.sheetRev ?? null);
    const nextMemoId = await getNextMemoId(tx);
    return {
      memoId,
      saleId,
      amountPaid: toMoneyString(amounts.amountPaid),
      dueAmount: toMoneyString(amounts.dueAmount),
      nextMemoId,
      sheetRev,
    };
  });
}

/**
 * Saves (or finalizes) counter sale rows atomically — assigning 1 unique sequential
 * memo number per individual car sale row.
 *  - Never overwrites an older sale's due using memo_id as sale_id.
 *  - Stores exact discount metadata in app_sale_meta and records a due row
 *    for every row whose net payable exceeds the amount paid.
 *  - Already live-counted rows keep their own memo_id and update in place without
 *    double-counting; remaining unpaid/due rows each receive their own next memo_id.
 */
export async function createSaleMemo(
  db: Db,
  input: SaleMemoInput
): Promise<{
  memoId: number;
  memoIds: number[];
  saleIds: number[];
  dueIds: number[];
  grandPaid: string;
  grandDue: string;
}> {
  if (input.rows.length === 0) {
    throw new Error("At least one service row is required to save a memo.");
  }

  return runTransaction(db, async (tx) => {
    const claimed = await claimSheetRows(tx, "sales", [...input.rows, ...(input.emptyRows ?? [])]);
    const rows = input.rows.map((row) =>
      row.sheetKey ? { ...row, existingSaleId: claimed.get(row.sheetKey) } : row
    );
    const carNames = rememberCarNames(rows.map((row) => row.carName));
    const amounts = rows.map(computeSaleRowAmounts);
    const dueMetaList = rows.map(resolveDueMeta);
    const accountHolderList = rows.map(resolveAccountHolder);
    const resolvedStaffList = rows.map((row) =>
      normalizePositiveIds(row.staffId, row.staffIds, "Select at least one staff member for each row.")
    );
    const resolvedServiceList = rows.map((row) =>
      normalizePositiveIds(row.serviceId, row.serviceIds, "Select at least one service for each row.")
    );
    const serviceChargeMap = await fetchServiceChargeMap(tx, resolvedServiceList);

    // Check which rows already have live main_sale records (zero double-counting on finalize)
    const candidateSaleIds = Array.from(
      new Set(
        rows
          .map((r) => r.existingSaleId)
          .filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0)
      )
    );
    const existingSaleMap = new Map<number, number | null>();
    if (candidateSaleIds.length > 0) {
      const ph = candidateSaleIds.map(() => "?").join(", ");
      const found = await tx.all<{ sale_id: number; memo_id: number | null }>(
        `SELECT sale_id, memo_id FROM main_sale WHERE sale_id IN (${ph})`,
        ...candidateSaleIds
      );
      for (const f of found) {
        existingSaleMap.set(f.sale_id, f.memo_id);
      }
    }

    // Assign 1 specific sequential memo_id to each sale row (preserving live-locked memo_ids)
    let nextMemo = await getNextMemoId(tx);
    const rowMemoIds: number[] = rows.map((row) => {
      const existingMemo =
        row.existingSaleId && existingSaleMap.has(row.existingSaleId)
          ? existingSaleMap.get(row.existingSaleId)
          : null;
      if (typeof existingMemo === "number" && existingMemo > 0) {
        return existingMemo;
      }
      const allocated = nextMemo;
      nextMemo += 1;
      return allocated;
    });
    const firstMemoId = rowMemoIds[0]!;

    // Fast pure-insert path when no live rows exist
    if (existingSaleMap.size === 0) {
      const sales = await tx.batch(
        rows.map((row, i) => ({
          sql: `INSERT INTO main_sale
                  (memo_id, sale_date, customer_name, car_name, color, car_reg, service_id, qty, stuff_id, sale_total, payment_status)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          args: [
            rowMemoIds[i]!,
            input.saleDate,
            row.customerMobile.trim(),
            row.carName.trim(),
            row.color.trim(),
            row.carReg.trim(),
            resolvedServiceList[i]![0]!,
            resolvedStaffList[i]![0]!,
            toMoneyNumber(amounts[i]!.amountPaid),
            row.paymentStatus,
          ],
        }))
      );
      const lines = sales.map((sale, i) => ({
        saleId: sale.lastInsertRowid,
        staffIds: resolvedStaffList[i]!,
        serviceIds: resolvedServiceList[i]!,
        dueMeta: dueMetaList[i]!,
        accountHolder: accountHolderList[i]!,
        row: rows[i]!,
        ...amounts[i]!,
      }));

      await tx.batch(
        lines.map((line) => ({
          sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder)
                VALUES (?, ?, ?, ?)`,
          args: [
            line.saleId,
            toMoneyString(line.grossTotal),
            toMoneyString(line.discountAmount),
            line.accountHolder,
          ],
        }))
      );

      const extraStmts = [
        ...lines.flatMap((line) =>
          line.staffIds.length > 1
            ? line.staffIds.map((staffId, sortOrder) => ({
                sql: `INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order)
                      VALUES (?, ?, ?)`,
                args: [line.saleId, staffId, sortOrder],
              }))
            : []
        ),
        ...lines.flatMap((line) =>
          line.serviceIds.length > 1
            ? line.serviceIds.map((serviceId, sortOrder) => ({
                sql: `INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order)
                      VALUES (?, ?, ?, ?)`,
                args: [line.saleId, serviceId, lineCharge(line.row, serviceId, serviceChargeMap), sortOrder],
              }))
            : []
        ),
      ];
      if (extraStmts.length > 0) {
        await tx.batch(extraStmts);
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

      const dueMetaStmts = owing.flatMap((line, idx) =>
        line.dueMeta
          ? [
              {
                sql: `INSERT INTO app_due_meta (due_id, reference_name, bill_image)
                      VALUES (?, ?, ?)`,
                args: [dues[idx]!.lastInsertRowid, line.dueMeta.referenceName, line.dueMeta.billImage],
              },
            ]
          : []
      );
      if (dueMetaStmts.length > 0) {
        await tx.batch(dueMetaStmts);
      }

      const closeIds = Array.from(
        new Set(
          [...rowMemoIds, input.existingMemoId, ...(input.openMemoIds ?? [])].filter(
            (id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0
          )
        )
      );
      await tx.batch([
        ...closeIds.map((id) => ({ sql: "DELETE FROM app_open_counter WHERE memo_id = ?", args: [id] })),
        ...carNames,
      ]);

      return {
        memoId: firstMemoId,
        memoIds: rowMemoIds,
        saleIds: lines.map((line) => line.saleId),
        dueIds: dues.map((due) => due.lastInsertRowid),
        grandPaid: toMoneyString(addMoney(...lines.map((line) => line.amountPaid))),
        grandDue: toMoneyString(addMoney(...owing.map((line) => line.dueAmount))),
      };
    }

    // Hybrid finalize path: update live-counted rows in place (keeping each row's own memo_id),
    // and insert remaining unpaid/due rows each with their own sequential memo_id.
    const saleIds: number[] = [];
    const dueIds: number[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const rowMemoId = rowMemoIds[i]!;
      const amt = amounts[i]!;
      const staffIds = resolvedStaffList[i]!;
      const serviceIds = resolvedServiceList[i]!;
      const existingId =
        row.existingSaleId && existingSaleMap.has(row.existingSaleId) ? row.existingSaleId : null;

      let saleId: number;
      if (existingId !== null) {
        saleId = existingId;
        await tx.batch([
          {
            sql: `UPDATE main_sale
                  SET memo_id = ?, sale_date = ?, customer_name = ?, car_name = ?, color = ?,
                      car_reg = ?, service_id = ?, stuff_id = ?, sale_total = ?, payment_status = ?
                  WHERE sale_id = ?`,
            args: [
              rowMemoId,
              input.saleDate,
              row.customerMobile.trim(),
              row.carName.trim(),
              row.color.trim(),
              row.carReg.trim(),
              serviceIds[0]!,
              staffIds[0]!,
              toMoneyNumber(amt.amountPaid),
              row.paymentStatus,
              saleId,
            ],
          },
          {
            sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder)
                  VALUES (?, ?, ?, ?)
                  ON CONFLICT(sale_id) DO UPDATE SET
                    gross_total = excluded.gross_total,
                    discount_percent = '0',
                    discount_amount = excluded.discount_amount,
                    account_holder = excluded.account_holder`,
            args: [
              saleId,
              toMoneyString(amt.grossTotal),
              toMoneyString(amt.discountAmount),
              accountHolderList[i]!,
            ],
          },
          { sql: "DELETE FROM app_sale_staff WHERE sale_id = ?", args: [saleId] },
          { sql: "DELETE FROM app_sale_service WHERE sale_id = ?", args: [saleId] },
          ...(staffIds.length > 1
            ? staffIds.map((staffId, sortOrder) => ({
                sql: "INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order) VALUES (?, ?, ?)",
                args: [saleId, staffId, sortOrder],
              }))
            : []),
          ...(serviceIds.length > 1
            ? serviceIds.map((serviceId, sortOrder) => ({
                sql: "INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order) VALUES (?, ?, ?, ?)",
                args: [saleId, serviceId, lineCharge(row, serviceId, serviceChargeMap), sortOrder],
              }))
            : []),
        ]);
      } else {
        const inserted = await tx.run(
          `INSERT INTO main_sale
             (memo_id, sale_date, customer_name, car_name, color, car_reg, service_id, qty, stuff_id, sale_total, payment_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          rowMemoId,
          input.saleDate,
          row.customerMobile.trim(),
          row.carName.trim(),
          row.color.trim(),
          row.carReg.trim(),
          serviceIds[0]!,
          staffIds[0]!,
          toMoneyNumber(amt.amountPaid),
          row.paymentStatus
        );
        saleId = inserted.lastInsertRowid;
        await tx.batch([
          {
            sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder)
                  VALUES (?, ?, ?, ?)`,
            args: [
              saleId,
              toMoneyString(amt.grossTotal),
              toMoneyString(amt.discountAmount),
              accountHolderList[i]!,
            ],
          },
          ...(staffIds.length > 1
            ? staffIds.map((staffId, sortOrder) => ({
                sql: "INSERT INTO app_sale_staff (sale_id, stuff_id, sort_order) VALUES (?, ?, ?)",
                args: [saleId, staffId, sortOrder],
              }))
            : []),
          ...(serviceIds.length > 1
            ? serviceIds.map((serviceId, sortOrder) => ({
                sql: "INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order) VALUES (?, ?, ?, ?)",
                args: [saleId, serviceId, lineCharge(row, serviceId, serviceChargeMap), sortOrder],
              }))
            : []),
        ]);
      }

      saleIds.push(saleId);
      const dueId = await syncSingleSaleDue(tx, saleId, input.saleDate, amt.dueAmount, dueMetaList[i]);
      if (dueId !== null) dueIds.push(dueId);
    }

    const closeIds = Array.from(
      new Set(
        [...rowMemoIds, input.existingMemoId, ...(input.openMemoIds ?? [])].filter(
          (id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0
        )
      )
    );
    await tx.batch([
      ...closeIds.map((id) => ({ sql: "DELETE FROM app_open_counter WHERE memo_id = ?", args: [id] })),
      ...carNames,
    ]);

    return {
      memoId: firstMemoId,
      memoIds: rowMemoIds,
      saleIds,
      dueIds,
      grandPaid: toMoneyString(addMoney(...amounts.map((a) => a.amountPaid))),
      grandDue: toMoneyString(addMoney(...amounts.map((a) => a.dueAmount))),
    };
  });
}

async function hydrateSaleRows(db: Db, rows: RawSaleRow[]): Promise<SaleListItem[]> {
  if (rows.length === 0) return [];

  const staffMap = new Map<number, Array<{ id: number; name: string }>>();
  const serviceMap = new Map<number, Array<{ id: number; name: string; charge: string }>>();
  const dueMap = new Map<number, { dueTotal: string; dueReceived: string; referenceName: DueReference | null }>();
  const saleIds = rows.map((r) => r.sale_id);
  const CHUNK_SIZE = 500;
  for (let i = 0; i < saleIds.length; i += CHUNK_SIZE) {
    const chunk = saleIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const [staffLinksRaw, svcLinksRaw, dueLinksRaw] = await db.batchRead([
      {
        sql: `SELECT ass.sale_id, ass.stuff_id, COALESCE(st.stuff_name, '—') AS stuff_name
              FROM app_sale_staff ass
              LEFT JOIN main_stuff st ON st.stuff_id = ass.stuff_id
              WHERE ass.sale_id IN (${placeholders})
              ORDER BY ass.sort_order ASC, ass.stuff_id ASC`,
        args: chunk,
      },
      {
        sql: `SELECT asv.sale_id, asv.service_id, COALESCE(sv.service_name, '—') AS service_name,
                     COALESCE(asv.service_charge, CAST(sv.service_charge AS TEXT), '0') AS service_charge
              FROM app_sale_service asv
              LEFT JOIN main_service sv ON sv.service_id = asv.service_id
              WHERE asv.sale_id IN (${placeholders})
              ORDER BY asv.sort_order ASC, asv.service_id ASC`,
        args: chunk,
      },
      {
        sql: `SELECT d.memo_id_id AS sale_id, CAST(d.due_total AS TEXT) AS due_total,
                     CAST(d.due_received AS TEXT) AS due_received, dm.reference_name
              FROM main_dues d
              LEFT JOIN app_due_meta dm ON dm.due_id = d.due_id
              WHERE d.memo_id_id IN (${placeholders})
              ORDER BY d.due_id DESC`,
        args: chunk,
      },
    ]);
    for (const l of (staffLinksRaw ?? []) as Array<{ sale_id: number; stuff_id: number; stuff_name: string }>) {
      const list = staffMap.get(l.sale_id) ?? [];
      list.push({ id: l.stuff_id, name: l.stuff_name });
      staffMap.set(l.sale_id, list);
    }
    for (const l of (svcLinksRaw ?? []) as Array<{
      sale_id: number;
      service_id: number;
      service_name: string;
      service_charge: string;
    }>) {
      const list = serviceMap.get(l.sale_id) ?? [];
      list.push({ id: l.service_id, name: l.service_name, charge: toMoneyString(l.service_charge) });
      serviceMap.set(l.sale_id, list);
    }
    for (const l of (dueLinksRaw ?? []) as Array<{
      sale_id: number;
      due_total: string;
      due_received: string;
      reference_name: string | null;
    }>) {
      if (!dueMap.has(l.sale_id)) {
        dueMap.set(l.sale_id, {
          dueTotal: toMoneyString(l.due_total),
          dueReceived: toMoneyString(l.due_received),
          referenceName: isDueReference(l.reference_name) ? l.reference_name : null,
        });
      }
    }
  }

  return rows.map((r) => {
    const linkedStaff = staffMap.get(r.sale_id);
    const primaryStaffName = r.stuff_name ?? "—";
    const staffIds = linkedStaff && linkedStaff.length > 0 ? linkedStaff.map((l) => l.id) : [r.stuff_id];
    const staffNames = linkedStaff && linkedStaff.length > 0 ? linkedStaff.map((l) => l.name) : [primaryStaffName];

    const linkedServices = serviceMap.get(r.sale_id);
    const primarySvcName = r.service_name ?? "—";
    const serviceIds =
      linkedServices && linkedServices.length > 0
        ? linkedServices.map((l) => l.id)
        : r.service_id !== null
          ? [r.service_id]
          : [];
    const serviceNames =
      linkedServices && linkedServices.length > 0
        ? linkedServices.map((l) => l.name.trim() || "—")
        : [primarySvcName];
    const serviceCharges =
      linkedServices && linkedServices.length > 0
        ? linkedServices.map((l) => l.charge)
        : [toMoneyString(r.gross_total ?? r.sale_total)];
    const dueInfo = dueMap.get(r.sale_id);

    return {
      saleId: r.sale_id,
      memoId: r.memo_id ?? 0,
      saleDate: r.sale_date,
      customerMobile: r.customer_name ?? "",
      carName: r.car_name ?? "",
      color: r.color ?? "",
      carReg: r.car_reg ?? "",
      serviceId: r.service_id,
      serviceName: linkedServices && linkedServices.length > 0 ? serviceNames.join(", ") : primarySvcName,
      serviceIds,
      serviceNames,
      serviceCharges,
      staffId: r.stuff_id,
      staffName: staffNames.join(", "),
      staffIds,
      staffNames,
      amountPaid: toMoneyString(r.sale_total),
      grossTotal: r.gross_total ? toMoneyString(r.gross_total) : null,
      discountAmount: r.discount_amount ? toMoneyString(r.discount_amount) : null,
      paymentStatus: (r.payment_status || "unpaid") as PaymentStatus,
      accountHolder: isAccountPayHolder(r.account_holder) ? r.account_holder : null,
      dueReference: dueInfo?.referenceName ?? null,
      dueTotal: dueInfo?.dueTotal ?? null,
      dueReceived: dueInfo?.dueReceived ?? null,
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
       m.gross_total, m.discount_amount, s.payment_status, m.account_holder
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
       m.gross_total, m.discount_amount, s.payment_status, m.account_holder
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
  options: { mobile?: string; registration?: string; memoId?: number; page?: number }
): Promise<PaginatedSalesResult> {
  const mobile = options.mobile?.trim() ?? "";
  const reg = options.registration?.trim() ?? "";
  const memoId = options.memoId ?? 0;

  const summary = (await db.get<{ c: number; total: number | string }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(sale_total), 0) AS total
     FROM main_sale
     WHERE (? = '' OR COALESCE(customer_name, '') LIKE '%' || ? || '%')
       AND (? = '' OR COALESCE(car_reg, '') LIKE '%' || ? || '%')
       AND (? = 0 OR memo_id = ?)`,
    mobile,
    mobile,
    reg,
    reg,
    memoId,
    memoId
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = await db.all<RawSaleRow>(
    `SELECT
       s.sale_id, s.memo_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
       s.service_id, sv.service_name, s.stuff_id, st.stuff_name,
       CAST(s.sale_total AS TEXT) AS sale_total,
       m.gross_total, m.discount_amount, s.payment_status, m.account_holder
     FROM main_sale s
     LEFT JOIN main_service sv ON sv.service_id = s.service_id
     LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
     LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
     WHERE (? = '' OR COALESCE(s.customer_name, '') LIKE '%' || ? || '%')
       AND (? = '' OR COALESCE(s.car_reg, '') LIKE '%' || ? || '%')
       AND (? = 0 OR s.memo_id = ?)
     ORDER BY s.memo_id DESC, s.sale_id ASC
     LIMIT ? OFFSET ?`,
    mobile,
    mobile,
    reg,
    reg,
    memoId,
    memoId,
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
  const [salesRaw, extraSvcRaw] = await db.batchRead([
    {
      sql: `SELECT
              s.sale_id,
              COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
              s.sale_date,
              CAST(s.sale_total AS TEXT) AS sale_total
            FROM main_sale s
            LEFT JOIN main_service sv ON sv.service_id = s.service_id
            WHERE s.sale_date BETWEEN ? AND ?
            ORDER BY COALESCE(sv.service_name, 'Unassigned Service') ASC, s.sale_date ASC`,
      args: [options.startDate, options.endDate],
    },
    {
      sql: `SELECT
              asv.sale_id,
              COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
              CAST(asv.service_charge AS TEXT) AS service_charge
            FROM app_sale_service asv
            JOIN main_sale s ON s.sale_id = asv.sale_id
            LEFT JOIN main_service sv ON sv.service_id = asv.service_id
            WHERE s.sale_date BETWEEN ? AND ?
            ORDER BY asv.sale_id ASC, asv.sort_order ASC, asv.service_id ASC`,
      args: [options.startDate, options.endDate],
    },
  ]);

  const rows = (salesRaw ?? []) as Array<{
    sale_id: number;
    service_name: string;
    sale_date: string;
    sale_total: string;
  }>;
  const extraBySale = new Map<number, Array<{ serviceName: string; charge: Decimal }>>();
  for (const e of (extraSvcRaw ?? []) as Array<{
    sale_id: number;
    service_name: string;
    service_charge: string;
  }>) {
    const arr = extraBySale.get(e.sale_id) ?? [];
    arr.push({ serviceName: e.service_name, charge: Decimal.max(0, toDecimal(e.service_charge)) });
    extraBySale.set(e.sale_id, arr);
  }

  // Aggregate per service and calendar date using exact Decimal.js arithmetic.
  // Multi-service vehicle rows allocate sale_total proportionally by service_charge so
  // every service gets accurate credit while grandTotal stays 100% reconciled.
  const map = new Map<string, Map<string, Decimal>>();
  let grandTotal = new Decimal(0);

  const credit = (serviceName: string, saleDate: string, amount: Decimal) => {
    let dayMap = map.get(serviceName);
    if (!dayMap) {
      dayMap = new Map<string, Decimal>();
      map.set(serviceName, dayMap);
    }
    const prev = dayMap.get(saleDate) ?? new Decimal(0);
    dayMap.set(saleDate, prev.plus(amount));
  };

  for (const r of rows) {
    const val = toDecimal(r.sale_total);
    grandTotal = grandTotal.plus(val);
    const multi = extraBySale.get(r.sale_id);
    if (!multi || multi.length <= 1) {
      credit(r.service_name, r.sale_date, val);
      continue;
    }

    const chargeSum = multi.reduce((acc, m) => acc.plus(m.charge), new Decimal(0));
    let remaining = val;
    for (let i = 0; i < multi.length; i++) {
      const entry = multi[i]!;
      if (i === multi.length - 1) {
        credit(entry.serviceName, r.sale_date, remaining);
      } else {
        const share = chargeSum.gt(0)
          ? val.times(entry.charge).dividedBy(chargeSum).toDecimalPlaces(2)
          : val.dividedBy(multi.length).toDecimalPlaces(2);
        credit(entry.serviceName, r.sale_date, share);
        remaining = remaining.minus(share);
      }
    }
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

export async function getOpenCounterMemos(
  db: Db
): Promise<Array<{ memoId: number; saleDate: string; rowCount: number }>> {
  const rows = await db.all<{ memo_id: number; sale_date: string; row_count: number }>(
    // Only what is on the sheet can be closed there; app_open_counter can hold a memo that no longer is
    `SELECT s.memo_id, s.sale_date, COUNT(*) AS row_count
     FROM app_sheet_row r
     INNER JOIN main_sale s ON s.sale_id = r.live_id
     WHERE r.sheet = 'sales'
     GROUP BY s.memo_id, s.sale_date
     ORDER BY s.memo_id DESC`
  );
  return rows.map((r) => ({
    memoId: Number(r.memo_id),
    saleDate: r.sale_date,
    rowCount: Number(r.row_count),
  }));
}

export type RemovedSaleSource = "counter" | "ledger";

export interface RemovedSaleRecord {
  id: number;
  source: RemovedSaleSource;
  memoId: number | null;
  saleId: number | null;
  saleDate: string;
  removedDate: string;
  removedTime: string;
  removedAt: string;
  removedBy: string;
  reason: string;
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  serviceNames: string;
  staffNames: string;
  grossTotal: string;
  discountAmount: string;
  amountPaid: string;
  paymentStatus: string;
  dueReference: string | null;
  accountHolder: AccountPayHolder | null;
  /** Due money collected on this sale before it was removed; it left the totals with the sale. */
  dueCollected: string;
}

export interface LogRemovedSaleInput {
  source: RemovedSaleSource;
  memoId?: number | null;
  saleId?: number | null;
  saleDate: string;
  removedBy?: string;
  reason: string;
  customerMobile?: string;
  carName?: string;
  color?: string;
  carReg?: string;
  serviceNames?: string;
  staffNames?: string;
  grossTotal?: string | number;
  discountAmount?: string | number;
  amountPaid?: string | number;
  paymentStatus?: string;
  dueReference?: string | null;
  accountHolder?: string | null;
  now?: Date;
}

export interface RemovedSalesListResult {
  items: RemovedSaleRecord[];
  totalCount: number;
  counterCount: number;
  ledgerCount: number;
  totalGrossRemoved: string;
  totalPaidRemoved: string;
}

async function dueCollectedOn(tx: DbExecutor, saleId: number): Promise<Decimal> {
  const row = await tx.get<{ t: number | string }>(
    "SELECT COALESCE(SUM(due_received), 0) AS t FROM main_dues WHERE memo_id_id = ?",
    saleId
  );
  return toDecimal(row?.t);
}

/** The counter sheet can't show what was collected on the Dues page, so it must not erase it unseen. */
async function refuseIfDueCollected(tx: DbExecutor, saleId: number): Promise<void> {
  const collected = await dueCollectedOn(tx, saleId);
  if (collected.gt(0)) {
    throw new Error(
      `৳ ${toMoneyString(collected)} of this car's due is already collected on the Dues page. To remove it anyway, delete it in Sales Ledger.`
    );
  }
}

async function insertRemovedSaleTx(tx: DbExecutor, input: LogRemovedSaleInput): Promise<number> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 2) {
    throw new Error("Enter a clear reason for removing this entry.");
  }
  const now = input.now ?? new Date();
  const removedDate = todayInDhaka(now);
  const removedTime = nowTimeInDhaka(now);
  const removedAt = now.toISOString();

  const res = await tx.run(
    `INSERT INTO app_removed_sale (
       source, memo_id, sale_id, sale_date, removed_date, removed_time, removed_at,
       removed_by, reason, customer_mobile, car_name, color, car_reg,
       service_names, staff_names, gross_total, discount_amount, amount_paid,
       payment_status, due_reference, account_holder, due_collected
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.source,
    input.memoId && input.memoId > 0 ? input.memoId : null,
    input.saleId && input.saleId > 0 ? input.saleId : null,
    input.saleDate,
    removedDate,
    removedTime,
    removedAt,
    (input.removedBy?.trim() || "Owner").slice(0, 100),
    cleanReason.slice(0, 500),
    (input.customerMobile ?? "").trim().slice(0, 30),
    (input.carName ?? "").trim().slice(0, 120),
    (input.color ?? "").trim().slice(0, 60),
    (input.carReg ?? "").trim().slice(0, 30),
    (input.serviceNames ?? "").trim().slice(0, 500),
    (input.staffNames ?? "").trim().slice(0, 300),
    toMoneyString(toDecimal(input.grossTotal ?? 0)),
    toMoneyString(toDecimal(input.discountAmount ?? 0)),
    toMoneyString(toDecimal(input.amountPaid ?? 0)),
    (input.paymentStatus ?? "unpaid").trim().toLowerCase() || "unpaid",
    input.dueReference && isDueReference(input.dueReference) ? input.dueReference : null,
    input.accountHolder && isAccountPayHolder(input.accountHolder) ? input.accountHolder : null,
    toMoneyString(input.saleId ? await dueCollectedOn(tx, input.saleId) : 0)
  );
  return res.lastInsertRowid;
}

async function deleteSaleRowTx(tx: DbExecutor, saleId: number): Promise<void> {
  const existing = await tx.get<{ memo_id: number | null }>(
    "SELECT memo_id FROM main_sale WHERE sale_id = ?",
    saleId
  );
  await tx.batch([
    {
      sql: "DELETE FROM app_due_meta WHERE due_id IN (SELECT due_id FROM main_dues WHERE memo_id_id = ?)",
      args: [saleId],
    },
    {
      sql: "DELETE FROM app_due_payment WHERE due_id IN (SELECT due_id FROM main_dues WHERE memo_id_id = ?)",
      args: [saleId],
    },
    { sql: "DELETE FROM main_dues WHERE memo_id_id = ?", args: [saleId] },
    { sql: "DELETE FROM app_sale_staff WHERE sale_id = ?", args: [saleId] },
    { sql: "DELETE FROM app_sale_service WHERE sale_id = ?", args: [saleId] },
    { sql: "DELETE FROM app_sale_meta WHERE sale_id = ?", args: [saleId] },
    { sql: "DELETE FROM main_sale WHERE sale_id = ?", args: [saleId] },
  ]);
  if (existing?.memo_id && existing.memo_id > 0) {
    const remaining = await tx.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM main_sale WHERE memo_id = ?",
      existing.memo_id
    );
    if ((remaining?.c ?? 0) === 0) {
      await tx.run("DELETE FROM app_open_counter WHERE memo_id = ?", existing.memo_id);
    }
  }
}

/** A counted row was set back to Unpaid or Due: its sale goes, the row stays on the open sheet. */
export async function uncountSheetRow(
  db: Db,
  ref: { sheetKey: string; sheetRev: number }
): Promise<{ nextMemoId: number; sheetRev: number }> {
  return runTransaction(db, async (tx) => {
    const liveId = await liveIdOfSheetRow(tx, "sales", ref);
    if (liveId !== null) {
      await refuseIfDueCollected(tx, liveId);
      await deleteSaleRowTx(tx, liveId);
    }
    const sheetRev = await linkSheetRow(tx, "sales", ref.sheetKey, null);
    return { nextMemoId: await getNextMemoId(tx), sheetRev };
  });
}

/**
 * Atomically logs a removed counter row into app_removed_sale (without counting it
 * as a memo) and — if it was already counted live — deletes its main_sale row so
 * its memo number is released back for the next real sale.
 */
export async function removeCounterRowAndLog(
  db: Db,
  input: Omit<LogRemovedSaleInput, "source"> & SheetRef
): Promise<{ removedId: number; nextMemoId: number }> {
  return runTransaction(db, async (tx) => {
    const claimed = await claimSheetRows(tx, "sales", [input]);
    const saleId = input.sheetKey ? claimed.get(input.sheetKey) : input.saleId;
    if (saleId) await refuseIfDueCollected(tx, saleId);
    const removedId = await insertRemovedSaleTx(tx, {
      ...input,
      saleId,
      memoId: null,
      source: "counter",
    });
    if (saleId && Number.isInteger(saleId) && saleId > 0) {
      await deleteSaleRowTx(tx, saleId);
    }
    const nextMemoId = await getNextMemoId(tx);
    return { removedId, nextMemoId };
  });
}

export interface SaleBillChanges {
  /** Null keeps the date (the open counter sheet has one date for all its cars). */
  saleDate: string | null;
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  /** Null when no line was changed: the services and the total stay as they are. */
  lines: Array<{ name: string; amount: string | number }> | null;
  discountAmount: string | number;
  amountPaid: string | number;
  paymentStatus: PaymentStatus;
  accountHolder: AccountPayHolder | null;
  dueReference: DueReference | null;
}

/** Service ids for the invoice's lines; a name that isn't in Setup > Services yet is added there. */
async function servicesForLines(
  tx: DbExecutor,
  lines: NonNullable<SaleBillChanges["lines"]>
): Promise<Map<number, Decimal>> {
  const known = await tx.all<{ service_id: number; service_name: string }>(
    `SELECT s.service_id, s.service_name FROM main_service s
     LEFT JOIN app_archived_entity a ON a.entity_type = 'service' AND a.entity_id = s.service_id
     ORDER BY a.entity_id IS NOT NULL, s.service_id`
  );
  const byName = new Map<string, number>();
  for (const s of known) {
    const name = s.service_name.trim().toLowerCase();
    if (!byName.has(name)) byName.set(name, s.service_id);
  }
  const charges = new Map<number, Decimal>();
  for (const line of lines) {
    const name = line.name.trim();
    if (!name) throw new Error("Every line on the invoice needs a service name.");
    let id = byName.get(name.toLowerCase());
    if (id === undefined) {
      const added = await tx.run(
        "INSERT INTO main_service (service_name, service_charge) VALUES (?, ?)",
        name,
        toMoneyNumber(line.amount)
      );
      id = added.lastInsertRowid;
      byName.set(name.toLowerCase(), id);
    }
    charges.set(id, (charges.get(id) ?? new Decimal(0)).plus(toDecimal(line.amount)));
  }
  return charges;
}

/** Saves what was changed on a sale's invoice to the sale itself, its due and, if it is still open, the counter sheet. */
export async function updateSaleFromBill(db: Db, saleId: number, bill: SaleBillChanges): Promise<void> {
  await runTransaction(db, async (tx) => {
    const sale = await tx.get<{ sale_date: string; payment_status: string; gross: string | number }>(
      `SELECT s.sale_date, s.payment_status,
              COALESCE(m.gross_total, s.sale_total + COALESCE((SELECT SUM(due_total) FROM main_dues WHERE memo_id_id = s.sale_id), 0)) AS gross
       FROM main_sale s LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id WHERE s.sale_id = ?`,
      saleId
    );
    if (!sale) throw new Error("This sale was removed on another device.");
    if (bill.lines?.length === 0) throw new Error("The invoice needs at least one line.");
    if (bill.paymentStatus === "due" && sale.payment_status !== "due") {
      throw new Error("A bill becomes Due on New Sale Memo, with its reference and signed bill photo.");
    }
    const sheetRow = await tx.get<{ row_key: string; data: string }>(
      "SELECT row_key, data FROM app_sheet_row WHERE sheet = 'sales' AND live_id = ?",
      saleId
    );
    const saleDate = bill.saleDate ?? sale.sale_date;
    const isPaid = bill.paymentStatus !== "unpaid" && bill.paymentStatus !== "due";
    if (sheetRow && (!isPaid || saleDate !== sale.sale_date)) {
      throw new Error("This car is still on the open counter sheet. Change its date or payment status on New Sale Memo.");
    }

    const charges = bill.lines && (await servicesForLines(tx, bill.lines));
    const serviceIds = charges ? [...charges.keys()] : [];
    const amounts = computeSaleRowAmounts({
      ...bill,
      grossTotal: charges ? toMoneyString(addMoney(...charges.values())) : sale.gross,
    });
    if (amounts.amountPaid.gt(amounts.netPayable)) {
      throw new Error("Amount paid can't be more than the bill's total after discount.");
    }
    const holder = bill.paymentStatus === "account" ? bill.accountHolder : null;
    if (bill.paymentStatus === "account" && !holder) {
      throw new Error("Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).");
    }
    await tx.batch([
      {
        sql: `UPDATE main_sale SET sale_date = ?, customer_name = ?, car_name = ?, color = ?, car_reg = ?,
                service_id = COALESCE(?, service_id), sale_total = ?, payment_status = ? WHERE sale_id = ?`,
        args: [
          saleDate,
          bill.customerMobile.trim(),
          bill.carName.trim(),
          bill.color.trim(),
          bill.carReg.trim(),
          serviceIds[0] ?? null,
          toMoneyNumber(amounts.amountPaid),
          bill.paymentStatus,
          saleId,
        ],
      },
      {
        sql: `INSERT INTO app_sale_meta (sale_id, gross_total, discount_amount, account_holder) VALUES (?, ?, ?, ?)
              ON CONFLICT(sale_id) DO UPDATE SET gross_total = excluded.gross_total, discount_percent = '0',
                discount_amount = excluded.discount_amount, account_holder = excluded.account_holder`,
        args: [saleId, toMoneyString(amounts.grossTotal), toMoneyString(amounts.discountAmount), holder],
      },
      ...(charges ? [{ sql: "DELETE FROM app_sale_service WHERE sale_id = ?", args: [saleId] }] : []),
      ...(charges && serviceIds.length > 1
        ? serviceIds.map((id, sortOrder) => ({
            sql: "INSERT INTO app_sale_service (sale_id, service_id, service_charge, sort_order) VALUES (?, ?, ?, ?)",
            args: [saleId, id, toMoneyString(charges.get(id)!), sortOrder],
          }))
        : []),
    ]);
    const dueId = await syncSingleSaleDue(tx, saleId, saleDate, amounts.dueAmount);
    if (dueId !== null && bill.dueReference) {
      await tx.run("UPDATE app_due_meta SET reference_name = ? WHERE due_id = ?", bill.dueReference, dueId);
    }
    await tx.batch(rememberCarNames([bill.carName]));

    if (sheetRow) {
      const data = {
        ...(JSON.parse(sheetRow.data) as Record<string, unknown>),
        customerMobile: bill.customerMobile.trim(),
        carName: bill.carName.trim(),
        ...colorFields(bill.color),
        carReg: bill.carReg.trim(),
        ...(charges && {
          serviceId: String(serviceIds[0]),
          extraServiceIds: serviceIds.slice(1).map(String),
          serviceRates: Object.fromEntries([...charges].map(([id, charge]) => [String(id), toMoneyString(charge)])),
        }),
        grossTotal: toMoneyString(amounts.grossTotal),
        discountAmount: toMoneyString(amounts.discountAmount),
        amountPaid: toMoneyString(amounts.amountPaid),
        paymentStatus: bill.paymentStatus,
        accountHolder: holder ?? "",
      };
      await tx.run(
        "INSERT OR REPLACE INTO app_sheet_row (sheet, row_key, live_id, data) VALUES ('sales', ?, ?, ?)",
        sheetRow.row_key,
        saleId,
        JSON.stringify(data)
      );
    }
  });
}

export async function listRemovedSales(
  db: Db,
  options: {
    startDate?: string;
    endDate?: string;
    query?: string;
    source?: "all" | RemovedSaleSource;
  } = {}
): Promise<RemovedSalesListResult> {
  const where: string[] = [];
  const args: Array<string | number> = [];

  if (options.startDate) {
    where.push("removed_date >= ?");
    args.push(options.startDate);
  }
  if (options.endDate) {
    where.push("removed_date <= ?");
    args.push(options.endDate);
  }
  if (options.source && options.source !== "all") {
    where.push("source = ?");
    args.push(options.source);
  }
  const q = options.query?.trim();
  if (q) {
    const like = `%${q}%`;
    where.push(
      `(car_name LIKE ? OR car_reg LIKE ? OR customer_mobile LIKE ? OR reason LIKE ? OR service_names LIKE ? OR staff_names LIKE ? OR removed_by LIKE ?)`
    );
    args.push(like, like, like, like, like, like, like);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const rows = await db.all<{
    id: number;
    source: string;
    memo_id: number | null;
    sale_id: number | null;
    sale_date: string;
    removed_date: string;
    removed_time: string;
    removed_at: string;
    removed_by: string;
    reason: string;
    customer_mobile: string;
    car_name: string;
    color: string;
    car_reg: string;
    service_names: string;
    staff_names: string;
    gross_total: string;
    discount_percent: string;
    discount_amount: string | null;
    amount_paid: string;
    payment_status: string;
    due_reference: string | null;
    account_holder: string | null;
    due_collected: string | null;
  }>(
    `SELECT
       id, source, memo_id, sale_id, sale_date, removed_date, removed_time, removed_at,
       removed_by, reason, customer_mobile, car_name, color, car_reg,
       service_names, staff_names, gross_total, discount_percent, discount_amount, amount_paid,
       payment_status, due_reference, account_holder, due_collected
     FROM app_removed_sale
     ${whereClause}
     ORDER BY removed_date DESC, id DESC
     LIMIT 500`,
    ...args
  );

  let counterCount = 0;
  let ledgerCount = 0;
  let totalGross = new Decimal(0);
  let totalPaid = new Decimal(0);

  const items: RemovedSaleRecord[] = rows.map((r) => {
    const src: RemovedSaleSource = r.source === "ledger" ? "ledger" : "counter";
    if (src === "ledger") ledgerCount += 1;
    else counterCount += 1;
    totalGross = totalGross.plus(toDecimal(r.gross_total));
    totalPaid = totalPaid.plus(toDecimal(r.amount_paid));
    return {
      id: Number(r.id),
      source: src,
      memoId: r.memo_id !== null ? Number(r.memo_id) : null,
      saleId: r.sale_id !== null ? Number(r.sale_id) : null,
      saleDate: r.sale_date,
      removedDate: r.removed_date,
      removedTime: r.removed_time,
      removedAt: r.removed_at,
      removedBy: r.removed_by,
      reason: r.reason,
      customerMobile: r.customer_mobile,
      carName: r.car_name,
      color: r.color,
      carReg: r.car_reg,
      serviceNames: r.service_names,
      staffNames: r.staff_names,
      grossTotal: toMoneyString(toDecimal(r.gross_total)),
      // Removed before discounts were in taka: only the percentage was kept
      discountAmount: toMoneyString(r.discount_amount ?? percentOf(r.gross_total, r.discount_percent)),
      amountPaid: toMoneyString(toDecimal(r.amount_paid)),
      paymentStatus: r.payment_status,
      dueReference: r.due_reference,
      accountHolder: isAccountPayHolder(r.account_holder) ? r.account_holder : null,
      dueCollected: toMoneyString(r.due_collected ?? 0),
    };
  });

  return {
    items,
    totalCount: items.length,
    counterCount,
    ledgerCount,
    totalGrossRemoved: toMoneyString(totalGross),
    totalPaidRemoved: toMoneyString(totalPaid),
  };
}

export async function deleteSale(
  db: Db,
  saleId: number,
  audit?: { reason: string; removedBy?: string; source?: RemovedSaleSource }
): Promise<void> {
  await runTransaction(db, async (tx) => {
    if (audit?.reason) {
      const sale = await tx.get<{
        sale_id: number;
        memo_id: number | null;
        sale_date: string;
        customer_name: string;
        car_name: string;
        color: string;
        car_reg: string;
        service_name: string | null;
        stuff_name: string | null;
        sale_total: string;
        payment_status: string;
        gross_total: string | null;
        discount_amount: string | null;
        account_holder: string | null;
        reference_name: string | null;
      }>(
        `SELECT
           s.sale_id,
           s.memo_id,
           s.sale_date,
           s.customer_name,
           s.car_name,
           s.color,
           s.car_reg,
           svc.service_name,
           st.stuff_name,
           CAST(s.sale_total AS TEXT) AS sale_total,
           s.payment_status,
           m.gross_total,
           m.discount_amount,
           m.account_holder,
           dm.reference_name
         FROM main_sale s
         LEFT JOIN main_service svc ON svc.service_id = s.service_id
         LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
         LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
         LEFT JOIN main_dues d ON d.memo_id_id = s.sale_id
         LEFT JOIN app_due_meta dm ON dm.due_id = d.due_id
         WHERE s.sale_id = ?
         LIMIT 1`,
        saleId
      );

      if (sale) {
        const [extraServices, extraStaff] = await Promise.all([
          tx.all<{ service_name: string }>(
            `SELECT svc.service_name
             FROM app_sale_service ass
             INNER JOIN main_service svc ON svc.service_id = ass.service_id
             WHERE ass.sale_id = ?
             ORDER BY ass.sort_order ASC`,
            saleId
          ),
          tx.all<{ stuff_name: string }>(
            `SELECT st.stuff_name
             FROM app_sale_staff ass
             INNER JOIN main_stuff st ON st.stuff_id = ass.stuff_id
             WHERE ass.sale_id = ?
             ORDER BY ass.sort_order ASC`,
            saleId
          ),
        ]);

        const serviceNames =
          extraServices.length > 0
            ? extraServices.map((r) => r.service_name.trim()).join(", ")
            : (sale.service_name ?? "").trim();
        const staffNames =
          extraStaff.length > 0
            ? extraStaff.map((r) => r.stuff_name.trim()).join(", ")
            : (sale.stuff_name ?? "").trim();

        await insertRemovedSaleTx(tx, {
          source: audit.source ?? "ledger",
          memoId: null,
          saleId: sale.sale_id,
          saleDate: sale.sale_date,
          removedBy: audit.removedBy,
          reason: audit.reason,
          customerMobile: sale.customer_name,
          carName: sale.car_name,
          color: sale.color,
          carReg: sale.car_reg,
          serviceNames,
          staffNames,
          grossTotal: sale.gross_total ?? sale.sale_total,
          discountAmount: sale.discount_amount ?? "0",
          amountPaid: sale.sale_total,
          paymentStatus: sale.payment_status,
          dueReference: sale.reference_name,
          accountHolder: sale.account_holder,
        });
      }
    }

    await deleteSaleRowTx(tx, saleId);
    await deleteLiveSheetRow(tx, "sales", saleId);
  });
}
