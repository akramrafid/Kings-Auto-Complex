import type { DatabaseSync } from "node:sqlite";
import { PAGE_SIZE } from "@/lib/constants";
import { subMoney, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface SalaryRecord {
  salaryId: number;
  salaryDate: string;
  staffId: number;
  staffName: string;
  amount: string;
  paidStatus: boolean;
}

export interface SalaryPeriodSummary {
  staffId: number;
  staffName: string;
  monthlySalary: string;
  received: string;
  remaining: string;
  paidStatus: boolean;
  startDate: string;
  endDate: string;
  payments: SalaryRecord[];
}

export interface StaffSalaryOverviewRow {
  staffId: number;
  staffName: string;
  monthlySalary: string;
  received: string;
  remaining: string;
  paidStatus: boolean;
  isArchived: boolean;
}

/**
 * Computes exact salary paid/remaining for a staff member in a date range.
 * Supports excludeSalaryId so editing an existing payment never double-counts it (Approved Fix #10).
 */
export function getSalaryPeriodSummary(
  db: DatabaseSync,
  input: { staffId: number; startDate: string; endDate: string; excludeSalaryId?: number }
): SalaryPeriodSummary | null {
  const staff = db
    .prepare(
      "SELECT stuff_id, COALESCE(stuff_name, '') AS stuff_name, CAST(stuff_salary AS TEXT) AS stuff_salary FROM main_stuff WHERE stuff_id = ?"
    )
    .get(input.staffId) as
    | { stuff_id: number; stuff_name: string; stuff_salary: string }
    | undefined;

  if (!staff) return null;

  const excludeId = input.excludeSalaryId ?? -1;
  const rows = db
    .prepare(
      `SELECT salary_id, salary_date, stuff_id, CAST(total AS TEXT) AS total, paid_status
       FROM main_salary
       WHERE stuff_id = ?
         AND salary_date BETWEEN ? AND ?
         AND salary_id != ?
       ORDER BY salary_date DESC, salary_id DESC`
    )
    .all(input.staffId, input.startDate, input.endDate, excludeId) as Array<{
    salary_id: number;
    salary_date: string;
    stuff_id: number;
    total: string;
    paid_status: number;
  }>;

  const totalSalary = toDecimal(staff.stuff_salary);
  const received = rows.reduce((acc, r) => acc.plus(toDecimal(r.total)), toDecimal(0));
  const remaining = subMoney(totalSalary, received);

  return {
    staffId: staff.stuff_id,
    staffName: staff.stuff_name,
    monthlySalary: toMoneyString(totalSalary),
    received: toMoneyString(received),
    remaining: toMoneyString(remaining),
    paidStatus: received.gte(totalSalary),
    startDate: input.startDate,
    endDate: input.endDate,
    payments: rows.map((r) => ({
      salaryId: r.salary_id,
      salaryDate: r.salary_date,
      staffId: r.stuff_id,
      staffName: staff.stuff_name,
      amount: toMoneyString(r.total),
      paidStatus: Boolean(r.paid_status),
    })),
  };
}

/**
 * Records a salary payment using the selected payroll period (Approved Fix #9).
 */
export function createSalaryPayment(
  db: DatabaseSync,
  input: {
    staffId: number;
    salaryDate: string;
    startDate: string;
    endDate: string;
    amount: string | number;
  }
): { salaryId: number; paidStatus: boolean } {
  const summary = getSalaryPeriodSummary(db, {
    staffId: input.staffId,
    startDate: input.startDate,
    endDate: input.endDate,
  });
  if (!summary) {
    throw new Error("Selected staff member does not exist.");
  }

  const payAmount = toDecimal(input.amount).toDecimalPlaces(2);
  if (payAmount.lte(0)) {
    throw new Error("Payment amount must be greater than ৳ 0.00.");
  }

  const totalReceivedAfter = toDecimal(summary.received).plus(payAmount);
  const paidStatus = totalReceivedAfter.gte(toDecimal(summary.monthlySalary));

  const info = db
    .prepare(
      "INSERT INTO main_salary (salary_date, stuff_id, total, paid_status) VALUES (?, ?, ?, ?)"
    )
    .run(input.salaryDate, input.staffId, toMoneyNumber(payAmount), paidStatus ? 1 : 0);

  return {
    salaryId: Number(info.lastInsertRowid),
    paidStatus,
  };
}

/**
 * Updates an existing salary payment without double-counting its previous amount (Approved Fix #10).
 */
export function updateSalaryPayment(
  db: DatabaseSync,
  input: {
    salaryId: number;
    staffId: number;
    salaryDate: string;
    startDate: string;
    endDate: string;
    amount: string | number;
  }
): { paidStatus: boolean } {
  const summaryExcludingSelf = getSalaryPeriodSummary(db, {
    staffId: input.staffId,
    startDate: input.startDate,
    endDate: input.endDate,
    excludeSalaryId: input.salaryId,
  });

  if (!summaryExcludingSelf) {
    throw new Error("Selected staff member does not exist.");
  }

  const newAmount = toDecimal(input.amount).toDecimalPlaces(2);
  if (newAmount.lte(0)) {
    throw new Error("Payment amount must be greater than ৳ 0.00.");
  }

  const totalReceivedAfter = toDecimal(summaryExcludingSelf.received).plus(newAmount);
  const paidStatus = totalReceivedAfter.gte(toDecimal(summaryExcludingSelf.monthlySalary));

  db.prepare(
    "UPDATE main_salary SET salary_date = ?, stuff_id = ?, total = ?, paid_status = ? WHERE salary_id = ?"
  ).run(
    input.salaryDate,
    input.staffId,
    toMoneyNumber(newAmount),
    paidStatus ? 1 : 0,
    input.salaryId
  );

  return { paidStatus };
}

export function listSalaries(
  db: DatabaseSync,
  options?: { query?: string; page?: number }
): { items: SalaryRecord[]; page: number; totalPages: number; totalCount: number } {
  const q = options?.query?.trim() ?? "";
  const { c: totalCount } = db
    .prepare(
      `SELECT COUNT(*) AS c FROM main_salary sal JOIN main_stuff st ON st.stuff_id = sal.stuff_id
       WHERE (? = '' OR COALESCE(st.stuff_name, '') LIKE '%' || ? || '%')`
    )
    .get(q, q) as { c: number };
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(options?.page ?? 1)), totalPages);
  const rows = db
    .prepare(
      `SELECT
         sal.salary_id,
         sal.salary_date,
         sal.stuff_id,
         COALESCE(st.stuff_name, '—') AS stuff_name,
         CAST(sal.total AS TEXT) AS total,
         sal.paid_status
       FROM main_salary sal
       JOIN main_stuff st ON st.stuff_id = sal.stuff_id
       WHERE (? = '' OR COALESCE(st.stuff_name, '') LIKE '%' || ? || '%')
       ORDER BY sal.salary_date DESC, sal.salary_id DESC
       LIMIT ? OFFSET ?`
    )
    .all(q, q, PAGE_SIZE, (page - 1) * PAGE_SIZE) as Array<{
    salary_id: number;
    salary_date: string;
    stuff_id: number;
    stuff_name: string;
    total: string;
    paid_status: number;
  }>;

  const items = rows.map((r) => ({
    salaryId: r.salary_id,
    salaryDate: r.salary_date,
    staffId: r.stuff_id,
    staffName: r.stuff_name,
    amount: toMoneyString(r.total),
    paidStatus: Boolean(r.paid_status),
  }));
  return { items, page, totalPages, totalCount };
}

export function getSalaryById(db: DatabaseSync, salaryId: number): SalaryRecord | null {
  const r = db
    .prepare(
      `SELECT
         sal.salary_id,
         sal.salary_date,
         sal.stuff_id,
         COALESCE(st.stuff_name, '—') AS stuff_name,
         CAST(sal.total AS TEXT) AS total,
         sal.paid_status
       FROM main_salary sal
       JOIN main_stuff st ON st.stuff_id = sal.stuff_id
       WHERE sal.salary_id = ?`
    )
    .get(salaryId) as
    | {
        salary_id: number;
        salary_date: string;
        stuff_id: number;
        stuff_name: string;
        total: string;
        paid_status: number;
      }
    | undefined;

  if (!r) return null;
  return {
    salaryId: r.salary_id,
    salaryDate: r.salary_date,
    staffId: r.stuff_id,
    staffName: r.stuff_name,
    amount: toMoneyString(r.total),
    paidStatus: Boolean(r.paid_status),
  };
}

export function deleteSalaryPayment(db: DatabaseSync, salaryId: number): void {
  db.prepare("DELETE FROM main_salary WHERE salary_id = ?").run(salaryId);
}

export function listStaffSalaryOverview(
  db: DatabaseSync,
  options: { startDate: string; endDate: string }
): StaffSalaryOverviewRow[] {
  const rows = db
    .prepare(
      `SELECT
         st.stuff_id,
         COALESCE(st.stuff_name, '—') AS stuff_name,
         CAST(st.stuff_salary AS TEXT) AS stuff_salary,
         COALESCE(
           (SELECT SUM(sal.total)
            FROM main_salary sal
            WHERE sal.stuff_id = st.stuff_id
              AND sal.salary_date BETWEEN ? AND ?),
           0
         ) AS received,
         CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
       FROM main_stuff st
       LEFT JOIN app_archived_entity a
         ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
       ORDER BY is_archived ASC, st.stuff_id ASC`
    )
    .all(options.startDate, options.endDate) as Array<{
    stuff_id: number;
    stuff_name: string;
    stuff_salary: string;
    received: number | string;
    is_archived: number;
  }>;

  return rows.map((r) => {
    const monthly = toDecimal(r.stuff_salary);
    const received = toDecimal(r.received);
    const remaining = subMoney(monthly, received);
    return {
      staffId: r.stuff_id,
      staffName: r.stuff_name,
      monthlySalary: toMoneyString(monthly),
      received: toMoneyString(received),
      remaining: toMoneyString(remaining),
      paidStatus: received.gte(monthly),
      isArchived: r.is_archived === 1,
    };
  });
}
