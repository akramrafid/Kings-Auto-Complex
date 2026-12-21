import React from "react";
import { requirePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { CarFormClient } from "../car-form-client";

export const metadata = { title: "Add Car" };

export default async function NewCarPage() {
  await requirePageSession();
  return (
    <div>
      <PageHeader title="Add Vehicle" subtitle="Add a vehicle entry to the Cars directory." />
      <CarFormClient mode="create" />
    </div>
  );
}
