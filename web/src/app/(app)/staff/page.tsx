import React from "react";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addMoney, toMoneyString } from "@/lib/money";
import { listStaff } from "@/server/catalog";
import { StaffTableClient } from "./staff-table-client";

export const metadata = { title: "Staff Directory" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const db = await getDb();
  const allStaff = await listStaff(db, { includeArchived: true });

  const activeAll = allStaff.filter((st) => !st.isArchived);
  const inactiveAllCount = allStaff.length - activeAll.length;
  const activeTotalSalary = toMoneyString(addMoney(...activeAll.map((st) => st.monthlySalary)));

  const q = search.toLowerCase();
  const items = q
    ? allStaff.filter(
        (st) =>
          st.staffName.toLowerCase().includes(q) || st.mobile.toLowerCase().includes(q)
      )
    : allStaff;

  return (
    <div className="space-y-5">
      <StaffTableClient
        items={items}
        search={search}
        summary={{
          totalCount: allStaff.length,
          activeCount: activeAll.length,
          inactiveCount: inactiveAllCount,
          activeTotalSalary,
        }}
      />
    </div>
  );
}
