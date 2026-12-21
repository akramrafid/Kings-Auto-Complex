import React from "react";
import { requirePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { StaffFormClient } from "../staff-form-client";

export const metadata = { title: "Add Staff" };

export default async function NewStaffPage() {
  await requirePageSession();
  return (
    <div>
      <PageHeader title="Add Staff Member" subtitle="Register a new technician, advisor, or workshop bay section." />
      <StaffFormClient mode="create" />
    </div>
  );
}
