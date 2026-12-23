import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStaffById } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { StaffFormClient } from "../../staff-form-client";

export const metadata = { title: "Edit Staff" };

export default async function EditStaffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/staff");
  const { id } = await params;
  const staffId = Number(id);
  if (!Number.isInteger(staffId) || staffId <= 0) notFound();
  const db = await getDb();
  const st = await getStaffById(db, staffId);
  if (!st) notFound();

  return (
    <div>
      <PageHeader title={`Edit Staff #${st.staffId}`} subtitle={st.staffName} />
      <StaffFormClient
        mode="edit"
        staffId={st.staffId}
        initial={{
          joinDate: st.joinDate,
          staffName: st.staffName,
          fatherName: st.fatherName,
          nid: st.nid,
          address: st.address,
          mobile: st.mobile,
          monthlySalary: st.monthlySalary,
          dutyDays: st.dutyDays,
        }}
      />
    </div>
  );
}
