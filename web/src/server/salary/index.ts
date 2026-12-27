import { defaultSalaryPeriod } from "@/lib/dates";
import { runTransaction, type Db, type DbExecutor } from "@/lib/db";
import { PAGE_SIZE } from "@/lib/constants";
import { subMoney, toDecimal, toMoneyNumber, toMoneyString } from "@/lib/money";

export interface SalaryRecord {
  salaryId: number;
  salaryDate: string;
  staffId: number;
  staffName: string;
  amount: string;
  paidStatus: boolean;
  /** The payroll period it was paid for. Null on payments from before this was kept. */
  period: SalaryPeriod | null;
}

export interface SalaryPeriod {
  startDate: string;
  endDate: string;
}

interface PeriodColumns {
  period_start: string | null;
  period_end: string | null;
}

const PERIOD_COLUMNS = "p.start_date AS period_start, p.end_date AS period_end";
const PERIOD_JOIN = "LEFT JOIN app_salary_period p ON p.salary_id = sal.salary_id";
/** A payment belongs to the period it was made for, or to its own date if that isn't known. */
const PERIOD_DAY = "COALESCE(p.start_date, sal.salary_date)";

const toPeriod = (r: PeriodColumns): SalaryPeriod | null =>
  r.period_start && r.period_end ? { startDate: r.period_start, endDate: r.period_end } : null;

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
export async function getSalaryPeriodSummary(
  db: Db,
  input: { staffId: number; startDate: string; endDate: string; excludeSalaryId?: number }
): Promise<SalaryPeriodSummary | null> {
  const excludeId = input.excludeSalaryId ?? -1;
  const [staff, rows] = await Promise.all([
    db.get<{ stuff_id: number; stuff_name: string; stuff_salary: string }>(
      "SELECT stuff_id, COALESCE(stuff_name, '') AS stuff_name, CAST(stuff_salary AS TEXT) AS stuff_salary FROM main_stuff WHERE stuff_id = ?",
      input.staffId
    ),
    db.all<{
      salary_id: number;
      salary_date: string;
      stuff_id: number;
      total: string;
      paid_status: number;
    } & PeriodColumns>(
      `SELECT sal.salary_id, sal.salary_date, sal.stuff_id, CAST(sal.total AS TEXT) AS total, sal.paid_status,
              ${PERIOD_COLUMNS}
       FROM main_salary sal ${PERIOD_JOIN}
       WHERE sal.stuff_id = ?
         AND ${PERIOD_DAY} BETWEEN ? AND ?
         AND sal.salary_id != ?
       ORDER BY sal.salary_date DESC, sal.salary_id DESC`,
      input.staffId,
      input.startDate,
      input.endDate,
      excludeId
    ),
  ]);

  if (!staff) return null;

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
      period: toPeriod(r),
    })),
  };
}

const savePeriod = (tx: DbExecutor, salaryId: number, period: SalaryPeriod) =>
  tx.run(
    "INSERT OR REPLACE INTO app_salary_period (salary_id, start_date, end_date) VALUES (?, ?, ?)",
    salaryId,
    period.startDate,
    period.endDate
  );

/** Marks each payment of a period Paid if, with the ones before it, it completes the monthly salary. */
async function refreshPaidStatus(tx: DbExecutor, staffId: number, period: SalaryPeriod): Promise<void> {
  const [staff, rows] = await Promise.all([
    tx.get<{ stuff_salary: string }>(
      "SELECT CAST(stuff_salary AS TEXT) AS stuff_salary FROM main_stuff WHERE stuff_id = ?",
      staffId
    ),
    tx.all<{ salary_id: number; total: string }>(
      `SELECT sal.salary_id, CAST(sal.total AS TEXT) AS total FROM main_salary sal ${PERIOD_JOIN}
       WHERE sal.stuff_id = ? AND ${PERIOD_DAY} BETWEEN ? AND ? ORDER BY sal.salary_id`,
      staffId,
      period.startDate,
      period.endDate
    ),
  ]);
  if (!staff || rows.length === 0) return;
  let received = toDecimal(0);
  await tx.batch(
    rows.map((r) => {
      received = received.plus(toDecimal(r.total));
      return {
        sql: "UPDATE main_salary SET paid_status = ? WHERE salary_id = ?",
        args: [received.gte(toDecimal(staff.stuff_salary)) ? 1 : 0, r.salary_id],
      };
    })
  );
}

/** Whose payment this is, and the period it counts in now. */
async function paymentPeriod(
  tx: DbExecutor,
  salaryId: number
): Promise<{ staffId: number; period: SalaryPeriod } | null> {
  const row = await tx.get<{ stuff_id: number; salary_date: string } & PeriodColumns>(
    `SELECT sal.stuff_id, sal.salary_date, ${PERIOD_COLUMNS} FROM main_salary sal ${PERIOD_JOIN} WHERE sal.salary_id = ?`,
    salaryId
  );
  return row ? { staffId: row.stuff_id, period: toPeriod(row) ?? defaultSalaryPeriod(row.salary_date) } : null;
}

/**
 * Records a salary payment using the selected payroll period (Approved Fix #9).
 */
export async function createSalaryPayment(
  db: Db,
  input: {
    staffId: number;
    salaryDate: string;
    startDate: string;
    endDate: string;
    amount: string | number;
  }
): Promise<{ salaryId: number; paidStatus: boolean }> {
  const summary = await getSalaryPeriodSummary(db, {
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

  const salaryId = await runTransaction(db, async (tx) => {
    const info = await tx.run(
      "INSERT INTO main_salary (salary_date, stuff_id, total, paid_status) VALUES (?, ?, ?, ?)",
      input.salaryDate,
      input.staffId,
      toMoneyNumber(payAmount),
      paidStatus ? 1 : 0
    );
    await savePeriod(tx, info.lastInsertRowid, input);
    return info.lastInsertRowid;
  });

  return { salaryId, paidStatus };
}

/**
 * Updates an existing salary payment without double-counting its previous amount (Approved Fix #10).
 */
export async function updateSalaryPayment(
  db: Db,
  input: {
    salaryId: number;
    staffId: number;
    salaryDate: string;
    startDate: string;
    endDate: string;
    amount: string | number;
  }
): Promise<{ paidStatus: boolean }> {
  const summaryExcludingSelf = await getSalaryPeriodSummary(db, {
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

  await runTransaction(db, async (tx) => {
    const before = await paymentPeriod(tx, input.salaryId);
    if (!before) throw new Error("This salary payment was removed on another device.");
    await tx.run(
      "UPDATE main_salary SET salary_date = ?, stuff_id = ?, total = ? WHERE salary_id = ?",
      input.salaryDate,
      input.staffId,
      toMoneyNumber(newAmount),
      input.salaryId
    );
    await savePeriod(tx, input.salaryId, input);
    await refreshPaidStatus(tx, before.staffId, before.period);
    await refreshPaidStatus(tx, input.staffId, input);
  });

  return { paidStatus };
}

export async function listSalaries(
  db: Db,
  options?: { query?: string; page?: number }
): Promise<{ items: SalaryRecord[]; page: number; totalPages: number; totalCount: number }> {
  const q = options?.query?.trim() ?? "";
  const countRow = (await db.get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM main_salary sal JOIN main_stuff st ON st.stuff_id = sal.stuff_id
     WHERE (? = '' OR COALESCE(st.stuff_name, '') LIKE '%' || ? || '%')`,
    q,
    q
  )) ?? { c: 0 };
  const totalCount = countRow.c;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(options?.page ?? 1)), totalPages);
  const rows = await db.all<{
    salary_id: number;
    salary_date: string;
    stuff_id: number;
    stuff_name: string;
    total: string;
    paid_status: number;
  } & PeriodColumns>(
    `SELECT
       sal.salary_id,
       sal.salary_date,
       sal.stuff_id,
       COALESCE(st.stuff_name, '—') AS stuff_name,
       CAST(sal.total AS TEXT) AS total,
       sal.paid_status,
       ${PERIOD_COLUMNS}
     FROM main_salary sal
     JOIN main_stuff st ON st.stuff_id = sal.stuff_id
     ${PERIOD_JOIN}
     WHERE (? = '' OR COALESCE(st.stuff_name, '') LIKE '%' || ? || '%')
     ORDER BY sal.salary_date DESC, sal.salary_id DESC
     LIMIT ? OFFSET ?`,
    q,
    q,
    PAGE_SIZE,
    (page - 1) * PAGE_SIZE
  );

  const items = rows.map((r) => ({
    salaryId: r.salary_id,
    salaryDate: r.salary_date,
    staffId: r.stuff_id,
    staffName: r.stuff_name,
    amount: toMoneyString(r.total),
    paidStatus: Boolean(r.paid_status),
    period: toPeriod(r),
  }));
  return { items, page, totalPages, totalCount };
}

export async function getSalaryById(db: Db, salaryId: number): Promise<SalaryRecord | null> {
  const r = await db.get<{
    salary_id: number;
    salary_date: string;
    stuff_id: number;
    stuff_name: string;
    total: string;
    paid_status: number;
  } & PeriodColumns>(
    `SELECT
       sal.salary_id,
       sal.salary_date,
       sal.stuff_id,
       COALESCE(st.stuff_name, '—') AS stuff_name,
       CAST(sal.total AS TEXT) AS total,
       sal.paid_status,
       ${PERIOD_COLUMNS}
     FROM main_salary sal
     JOIN main_stuff st ON st.stuff_id = sal.stuff_id
     ${PERIOD_JOIN}
     WHERE sal.salary_id = ?`,
    salaryId
  );

  if (!r) return null;
  return {
    salaryId: r.salary_id,
    salaryDate: r.salary_date,
    staffId: r.stuff_id,
    staffName: r.stuff_name,
    amount: toMoneyString(r.total),
    paidStatus: Boolean(r.paid_status),
    period: toPeriod(r),
  };
}

export async function deleteSalaryPayment(db: Db, salaryId: number): Promise<void> {
  await runTransaction(db, async (tx) => {
    const before = await paymentPeriod(tx, salaryId);
    if (!before) return;
    await tx.run("DELETE FROM app_salary_period WHERE salary_id = ?", salaryId);
    await tx.run("DELETE FROM main_salary WHERE salary_id = ?", salaryId);
    await refreshPaidStatus(tx, before.staffId, before.period);
  });
}

export async function listStaffSalaryOverview(
  db: Db,
  options: { startDate: string; endDate: string }
): Promise<StaffSalaryOverviewRow[]> {
  const rows = await db.all<{
    stuff_id: number;
    stuff_name: string;
    stuff_salary: string;
    received: number | string;
    is_archived: number;
  }>(
    `SELECT
       st.stuff_id,
       COALESCE(st.stuff_name, '—') AS stuff_name,
       CAST(st.stuff_salary AS TEXT) AS stuff_salary,
       COALESCE(
         (SELECT SUM(sal.total)
          FROM main_salary sal ${PERIOD_JOIN}
          WHERE sal.stuff_id = st.stuff_id
            AND ${PERIOD_DAY} BETWEEN ? AND ?),
         0
       ) AS received,
       CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
     FROM main_stuff st
     LEFT JOIN app_archived_entity a
       ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
     ORDER BY is_archived ASC, st.stuff_id ASC`,
    options.startDate,
    options.endDate
  );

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
