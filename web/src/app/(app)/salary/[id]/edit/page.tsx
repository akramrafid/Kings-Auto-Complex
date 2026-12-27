import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { defaultSalaryPeriod, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listStaff } from "@/server/catalog";
import { getSalaryById } from "@/server/salary";
import { PageHeader } from "@/components/ui/page-header";
import { SalaryPayFormClient } from "@/app/(app)/salary/pay/salary-pay-client";

export const metadata = { title: "Edit Salary Payment" };

export default async function EditSalaryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/salary");
  const { id } = await params;
  const salaryId = Number(id);
  if (!Number.isInteger(salaryId) || salaryId <= 0) notFound();

  const db = await getDb();
  const [salary, staff] = await Promise.all([
    getSalaryById(db, salaryId),
    listStaff(db, { includeArchived: true }),
  ]);
  if (!salary) notFound();

  const period = salary.period ?? defaultSalaryPeriod(salary.salaryDate || todayInDhaka());

  return (
    <div>
      <PageHeader
        title={`Edit Salary Payment #${salary.salaryId}`}
        subtitle={`${salary.staffName} · Editing excludes this payment's previous amount when recomputing period status.`}
      />
      <SalaryPayFormClient
        mode="edit"
        salaryId={salary.salaryId}
        staff={staff.map((s) => ({
          staffId: s.staffId,
          staffName: s.staffName,
          monthlySalary: s.monthlySalary,
        }))}
        initialStaffId={salary.staffId}
        initialStartDate={period.startDate}
        initialEndDate={period.endDate}
        initialSalaryDate={salary.salaryDate}
        initialAmount={salary.amount}
      />
    </div>
  );
}
