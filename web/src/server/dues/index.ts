import Decimal from "decimal.js";
import { runTransaction, type Db } from "@/lib/db";
import { subMoney, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface DuePaymentLog {
  id: number;
  amount: string;
  paidDate: string;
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
  carReg: string;
  serviceName: string;
  dueTotal: string;
  dueReceived: string;
  remaining: string;
  payments: DuePaymentLog[];
}

export async function listDues(
  db: Db,
  options?: { query?: string; pendingOnly?: boolean }
): Promise<{ items: DueRecord[]; totalOutstanding: string; totalCount: number }> {
  const query = options?.query?.trim() ?? "";
  const pendingClause = options?.pendingOnly
    ? "CAST(d.due_total AS REAL) > 0 AND CAST(d.due_received AS REAL) < CAST(d.due_total AS REAL)"
    : "CAST(d.due_total AS REAL) > CAST(d.due_received AS REAL)";

  const [rows, paymentRows] = await Promise.all([
    db.all<{
      due_id: number;
      sale_id: number;
      memo_id: number;
      due_date: string;
      due_received_date: string | null;
      customer_name: string;
      car_name: string;
      car_reg: string;
      service_name: string;
      due_total: string;
      due_received: string;
    }>(
      `SELECT
         d.due_id,
         d.memo_id_id AS sale_id,
         COALESCE(s.memo_id, 0) AS memo_id,
         d.due_date,
         d.due_received_date,
         COALESCE(s.customer_name, '') AS customer_name,
         COALESCE(s.car_name, '') AS car_name,
         COALESCE(s.car_reg, '') AS car_reg,
         COALESCE(sv.service_name, '—') AS service_name,
         CAST(d.due_total AS TEXT) AS due_total,
         CAST(d.due_received AS TEXT) AS due_received
       FROM main_dues d
       JOIN main_sale s ON s.sale_id = d.memo_id_id
       LEFT JOIN main_service sv ON sv.service_id = s.service_id
       WHERE ${pendingClause}
         AND (
           ? = ''
           OR COALESCE(s.customer_name, '') LIKE '%' || ? || '%'
           OR COALESCE(s.car_name, '') LIKE '%' || ? || '%'
           OR COALESCE(s.car_reg, '') LIKE '%' || ? || '%'
           OR CAST(s.memo_id AS TEXT) LIKE '%' || ? || '%'
         )
       ORDER BY s.memo_id DESC, d.due_id DESC`,
      query,
      query,
      query,
      query,
      query
    ),
    db.all<{ id: number; due_id: number; amount: string; paid_date: string; note: string }>(
      "SELECT id, due_id, amount, paid_date, COALESCE(note, '') AS note FROM app_due_payment ORDER BY paid_date DESC, id DESC"
    ),
  ]);

  const paymentsByDue = new Map<number, DuePaymentLog[]>();
  for (const p of paymentRows) {
    const arr = paymentsByDue.get(p.due_id) ?? [];
    arr.push({
      id: p.id,
      amount: toMoneyString(p.amount),
      paidDate: p.paid_date,
      note: p.note,
    });
    paymentsByDue.set(p.due_id, arr);
  }

  let totalOutstanding = new Decimal(0);
  const items: DueRecord[] = rows.map((r) => {
    const remaining = Decimal.max(0, subMoney(r.due_total, r.due_received));
    totalOutstanding = totalOutstanding.plus(remaining);
    return {
      dueId: r.due_id,
      saleId: r.sale_id,
      memoId: r.memo_id,
      dueDate: r.due_date,
      dueReceivedDate: r.due_received_date,
      customerMobile: r.customer_name,
      carName: r.car_name,
      carReg: r.car_reg,
      serviceName: r.service_name,
      dueTotal: toMoneyString(r.due_total),
      dueReceived: toMoneyString(r.due_received),
      remaining: toMoneyString(remaining),
      payments: paymentsByDue.get(r.due_id) ?? [],
    };
  });

  return {
    items,
    totalOutstanding: toMoneyString(totalOutstanding),
    totalCount: items.length,
  };
}

/**
 * Records a partial or full due collection.
 * Fixes Approved Issues #4 & #13:
 *  - Validates amount > 0 and amount <= remaining (using exact Decimal math).
 *  - Inserts a dedicated dated payment row in app_due_payment so statements attribute
 *    each collection to the exact day it was received, while also updating main_dues
 *    for full legacy rollback compatibility.
 */
export async function collectDuePayment(
  db: Db,
  input: { dueId: number; amount: string | number; today: string; note?: string }
): Promise<{ ok: true; newReceived: string; newRemaining: string } | { ok: false; error: string }> {
  const receiveAmt = toDecimal(input.amount).toDecimalPlaces(2);
  if (receiveAmt.lte(0)) {
    return { ok: false, error: "Payment amount must be greater than ৳ 0.00." };
  }

  return runTransaction(db, async (tx) => {
    const row = await tx.get<{
      due_id: number;
      due_date: string;
      due_received_date: string | null;
      due_total: string;
      due_received: string;
    }>(
      `SELECT due_id, due_date, due_received_date,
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

    if (receiveAmt.gt(remaining)) {
      return {
        ok: false as const,
        error: `Amount exceeds remaining due (৳ ${remaining.toFixed(2)}).`,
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
          "INSERT INTO app_due_payment (due_id, amount, paid_date, note) VALUES (?, ?, ?, ?)",
          input.dueId,
          toMoneyString(prevReceived),
          row.due_received_date && row.due_received_date.trim() ? row.due_received_date : row.due_date,
          "Legacy prior collection"
        );
      }
    }

    const newReceived = prevReceived.plus(receiveAmt).toDecimalPlaces(2);
    const newRemaining = total.minus(newReceived).toDecimalPlaces(2);

    await tx.run(
      "INSERT INTO app_due_payment (due_id, amount, paid_date, note) VALUES (?, ?, ?, ?)",
      input.dueId,
      toMoneyString(receiveAmt),
      input.today,
      input.note?.trim() ?? ""
    );

    await tx.run(
      "UPDATE main_dues SET due_received = ?, due_received_date = ? WHERE due_id = ?",
      toMoneyNumber(newReceived),
      input.today,
      input.dueId
    );

    return {
      ok: true as const,
      newReceived: toMoneyString(newReceived),
      newRemaining: toMoneyString(newRemaining),
    };
  });
}
