import React from "react";
import Link from "next/link";
import { ListOrdered, Users } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { defaultSalaryPeriod, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listStaff } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { SalaryPayFormClient } from "./salary-pay-client";

export const metadata = { title: "Pay Salary" };

export default async function PaySalaryPage({
  searchParams,
}: {
  searchParams: Promise<{ staffId?: string }>;
}) {
  await requireWritePageSession("/salary");
  const params = await searchParams;
  const db = await getDb();
  const today = todayInDhaka();
  const period = defaultSalaryPeriod(today);
  const staff = await listStaff(db, { includeArchived: false });
  const requestedId = Number(params.staffId);
  const initialStaffId = staff.some((s) => s.staffId === requestedId)
    ? requestedId
    : (staff[0]?.staffId ?? 0);

  return (
    <div>
      <PageHeader
        title="Pay Staff Salary"
        subtitle="Real-time 15th-to-14th payroll lookup. Paid status is evaluated against the selected payroll period."
        actions={
          <>
            <Link href="/salary" className="kac-btn kac-btn-secondary kac-btn-sm">
              <ListOrdered className="h-4 w-4" />
              Payments List
            </Link>
            <Link href="/salary/staff" className="kac-btn kac-btn-secondary kac-btn-sm">
              <Users className="h-4 w-4" />
              Staff Overview
            </Link>
          </>
        }
      />

      {staff.length === 0 ? (
        <div className="kac-sheet p-8 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
          Add staff members before recording salaries.
        </div>
      ) : (
        <SalaryPayFormClient
          mode="create"
          staff={staff.map((s) => ({
            staffId: s.staffId,
            staffName: s.staffName,
            monthlySalary: s.monthlySalary,
          }))}
          initialStaffId={initialStaffId}
          initialStartDate={period.startDate}
          initialEndDate={period.endDate}
          initialSalaryDate={today}
        />
      )}
    </div>
  );
}
