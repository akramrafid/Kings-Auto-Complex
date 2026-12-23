import { PAGE_SIZE } from "@/lib/constants";
import { runTransaction, type Db } from "@/lib/db";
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

interface RawExpenseRow {
  cost_id: number;
  cost_date: string;
  cost_name: string | null;
  cost_amount: string;
}

function mapExpenses(rows: RawExpenseRow[]): ExpenseRecord[] {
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

export async function listRecentExpenseIds(db: Db, limit = 300): Promise<number[]> {
  const rows = await db.all<{ cost_id: number }>(
    "SELECT cost_id FROM main_cost ORDER BY cost_id DESC LIMIT ?",
    limit
  );
  return rows.map((r) => r.cost_id);
}

/**
 * Live-saves or updates a single daily expense row when clicking Add Row so
 * Dashboard and Today's Expenses reflect the expense immediately while keeping
 * the sheet open until end-of-day Confirm & Save.
 */
export async function upsertLiveExpenseRow(
  db: Db,
  input: {
    costId?: number | null;
    costDate: string;
    costName: string;
    costAmount: string | number;
  }
): Promise<{ costId: number }> {
  const amount = toMoneyNumber(input.costAmount);
  if (!(amount > 0)) {
    throw new Error("Expense amount must be greater than 0.");
  }

  return runTransaction(db, async (tx) => {
    const existing =
      input.costId && Number.isInteger(input.costId) && input.costId > 0
        ? await tx.get<{ cost_id: number }>(
            "SELECT cost_id FROM main_cost WHERE cost_id = ?",
            input.costId
          )
        : undefined;

    if (existing) {
      await tx.run(
        "UPDATE main_cost SET cost_date = ?, cost_name = ?, cost_amount = ? WHERE cost_id = ?",
        input.costDate,
        input.costName.trim() || null,
        amount,
        existing.cost_id
      );
      return { costId: existing.cost_id };
    }

    const inserted = await tx.run(
      "INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, ?, ?)",
      input.costDate,
      input.costName.trim() || null,
      amount
    );
    return { costId: inserted.lastInsertRowid };
  });
}

export async function createExpenses(
  db: Db,
  input: {
    costDate: string;
    rows: Array<{
      costName: string;
      costAmount: string | number;
      existingCostId?: number | null;
    }>;
  }
): Promise<number[]> {
  if (input.rows.length === 0) {
    throw new Error("Add at least one expense row.");
  }

  return runTransaction(db, async (tx) => {
    const candidateIds = Array.from(
      new Set(
        input.rows
          .map((r) => r.existingCostId)
          .filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0)
      )
    );
    const existingSet = new Set<number>();
    if (candidateIds.length > 0) {
      const ph = candidateIds.map(() => "?").join(", ");
      const found = await tx.all<{ cost_id: number }>(
        `SELECT cost_id FROM main_cost WHERE cost_id IN (${ph})`,
        ...candidateIds
      );
      for (const f of found) existingSet.add(f.cost_id);
    }

    // Fast pure-insert path when no live rows exist
    if (existingSet.size === 0) {
      const saved = await tx.batch(
        input.rows.map((row) => ({
          sql: "INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, ?, ?)",
          args: [input.costDate, row.costName.trim() || null, toMoneyNumber(row.costAmount)],
        }))
      );
      return saved.map((row) => row.lastInsertRowid);
    }

    const ids: number[] = [];
    for (const row of input.rows) {
      const existingId =
        row.existingCostId && existingSet.has(row.existingCostId) ? row.existingCostId : null;
      if (existingId !== null) {
        await tx.run(
          "UPDATE main_cost SET cost_date = ?, cost_name = ?, cost_amount = ? WHERE cost_id = ?",
          input.costDate,
          row.costName.trim() || null,
          toMoneyNumber(row.costAmount),
          existingId
        );
        ids.push(existingId);
      } else {
        const inserted = await tx.run(
          "INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, ?, ?)",
          input.costDate,
          row.costName.trim() || null,
          toMoneyNumber(row.costAmount)
        );
        ids.push(inserted.lastInsertRowid);
      }
    }
    return ids;
  });
}

export async function listExpensesToday(
  db: Db,
  today: string,
  page = 1
): Promise<PaginatedExpensesResult> {
  const summary = (await db.get<{ c: number; total: number | string }>(
    "SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total FROM main_cost WHERE cost_date = ?",
    today
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = await db.all<RawExpenseRow>(
    `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
     FROM main_cost
     WHERE cost_date = ?
     ORDER BY cost_id DESC
     LIMIT ? OFFSET ?`,
    today,
    PAGE_SIZE,
    offset
  );

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function listExpensesRange(
  db: Db,
  options: { startDate: string; endDate: string; page?: number; allRows?: boolean }
): Promise<PaginatedExpensesResult> {
  const summary = (await db.get<{ c: number; total: number | string }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total
     FROM main_cost
     WHERE cost_date BETWEEN ? AND ?`,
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

  const rows = await db.all<RawExpenseRow>(
    `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
     FROM main_cost
     WHERE cost_date BETWEEN ? AND ?
     ORDER BY cost_id DESC
     ${limitClause}`,
    ...params
  );

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function listExpensesAll(
  db: Db,
  options: { search?: string; page?: number }
): Promise<PaginatedExpensesResult> {
  const search = options.search?.trim() ?? "";
  const summary = (await db.get<{ c: number; total: number | string }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(cost_amount), 0) AS total
     FROM main_cost
     WHERE (? = '' OR COALESCE(cost_name, '') LIKE '%' || ? || '%')`,
    search,
    search
  )) ?? { c: 0, total: 0 };

  const totalPages = Math.max(1, Math.ceil(summary.c / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(options.page ?? 1)), totalPages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rows = await db.all<RawExpenseRow>(
    `SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount
     FROM main_cost
     WHERE (? = '' OR COALESCE(cost_name, '') LIKE '%' || ? || '%')
     ORDER BY cost_id DESC
     LIMIT ? OFFSET ?`,
    search,
    search,
    PAGE_SIZE,
    offset
  );

  return {
    items: mapExpenses(rows),
    page: safePage,
    totalPages,
    totalCount: summary.c,
    totalAmount: toMoneyString(summary.total),
  };
}

export async function getExpenseById(db: Db, costId: number): Promise<ExpenseRecord | null> {
  const row = await db.get<RawExpenseRow>(
    "SELECT cost_id, cost_date, cost_name, CAST(cost_amount AS TEXT) AS cost_amount FROM main_cost WHERE cost_id = ?",
    costId
  );
  if (!row) return null;
  return mapExpenses([row])[0] ?? null;
}

export async function updateExpense(
  db: Db,
  costId: number,
  input: { costName: string; costAmount: string | number }
): Promise<void> {
  await db.run(
    "UPDATE main_cost SET cost_name = ?, cost_amount = ? WHERE cost_id = ?",
    input.costName.trim() || null,
    toMoneyNumber(input.costAmount),
    costId
  );
}

export async function deleteExpense(db: Db, costId: number): Promise<void> {
  await db.run("DELETE FROM main_cost WHERE cost_id = ?", costId);
}
