import type { DatabaseSync } from "node:sqlite";
import { PAGE_SIZE } from "@/lib/constants";
import { runTransaction } from "@/lib/db";
import { toMoneyNumber, toMoneyString } from "@/lib/money";

export interface ExpenseRecord {
  costId: number;
  costDate: string;
  costName: string;
  costAmount: string;
}

export interface PaginatedExpensesResult {
  items: ExpenseRecord[];
  page: number;
  totalPages: number;
  totalCount: number;
  totalAmount: string;
}

function mapExpenses(
  rows: Array<{
    cost_id: number;
    cost_date: string;
    cost_name: string | null;
    cost_amount: string;
  }>
): ExpenseRecord[] {
  return rows.map((r) => ({
    costId: r.cost_id,
    costDate: r.cost_date,
    costName: cleanCostName(r.cost_name),
    costAmount: toMoneyString(r.cost_amount),
  }));
}

function cleanCostName(name: string | null): string {
  if (!name) return "";
  return name.trim().toLowerCase() === "none" ? "" : name;
}

export function createExpenses(
  db: DatabaseSync,
  input: { costDate: string; rows: Array<{ costName: string; costAmount: string | number }> }
): number[] {
  if (input.rows.length === 0) {
    throw new Error("Add at least one expense row.");
  }

  return runTransaction(db, () => {
    const stmt = db.prepare(
      "INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, ?, ?)"
    );
    const ids: number[] = [];
    for (const row of input.rows) {
      const cleanName = row.costName.trim() || null;
      const info = stmt.run(input.costDate, cleanName, toMoneyNumber(row.costAmount));
      ids.push(Number(info.lastInsertRowid));
    }
    return ids;
  });
}

export function listExpensesToday(
  db: DatabaseSync,
  today: string,
  page = 1
): PaginatedExpensesResult {
  const summary = db
    .prepare(
      "SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total FROM main_cost WHERE cost_date = ?"
    )
    .get(today) as { c: number; total: number | string };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = db
    .prepare(
      `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
       FROM main_cost
       WHERE cost_date = ?
       ORDER BY cost_id DESC
       LIMIT ? OFFSET ?`
    )
    .all(today, PAGE_SIZE, offset) as Parameters<typeof mapExpenses>[0];

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function listExpensesRange(
  db: DatabaseSync,
  options: { startDate: string; endDate: string; page?: number; allRows?: boolean }
): PaginatedExpensesResult {
  const summary = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total
       FROM main_cost
       WHERE cost_date BETWEEN ? AND ?`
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
      `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
       FROM main_cost
       WHERE cost_date BETWEEN ? AND ?
       ORDER BY cost_id DESC
       ${limitClause}`
    )
    .all(...params) as Parameters<typeof mapExpenses>[0];

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function listExpensesAll(
  db: DatabaseSync,
  options: { search?: string; page?: number }
): PaginatedExpensesResult {
  const search = options.search?.trim() ?? "";
  const summary = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total
       FROM main_cost
       WHERE (? = '' OR COALESCE(cost_name, '') LIKE '%' || ? || '%')`
    )
    .get(search, search) as { c: number; total: number | string };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = db
    .prepare(
      `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
       FROM main_cost
       WHERE (? = '' OR COALESCE(cost_name, '') LIKE '%' || ? || '%')
       ORDER BY cost_id DESC
       LIMIT ? OFFSET ?`
    )
    .all(search, search, PAGE_SIZE, offset) as Parameters<typeof mapExpenses>[0];

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export function getExpenseById(db: DatabaseSync, costId: number): ExpenseRecord | null {
  const row = db
    .prepare(
      "SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount FROM main_cost WHERE cost_id = ?"
    )
    .get(costId) as
    | { cost_id: number; cost_date: string; cost_name: string | null; cost_amount: string }
    | undefined;
  if (!row) return null;
  return mapExpenses([row])[0] ?? null;
}

export function updateExpense(
  db: DatabaseSync,
  costId: number,
  input: { costName: string; costAmount: string | number }
): void {
  db.prepare("UPDATE main_cost SET cost_name = ?, cost_amount = ? WHERE cost_id = ?").run(
    input.costName.trim() || null,
    toMoneyNumber(input.costAmount),
    costId
  );
}

export function deleteExpense(db: DatabaseSync, costId: number): void {
  db.prepare("DELETE FROM main_cost WHERE cost_id = ?").run(costId);
}
