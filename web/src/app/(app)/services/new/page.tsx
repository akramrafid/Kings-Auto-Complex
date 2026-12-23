import React from "react";
import { requireWritePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { ServiceFormClient } from "../service-form-client";

export const metadata = { title: "New Service" };

export default async function NewServicePage() {
  await requireWritePageSession("/services");
  return (
    <div>
      <PageHeader title="Create Service" subtitle="Add a workshop service and default counter charge." />
      <ServiceFormClient mode="create" />
    </div>
  );
}
