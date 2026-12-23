import React from "react";
import { requireWritePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { CarFormClient } from "../car-form-client";

export const metadata = { title: "Add Car" };

export default async function NewCarPage() {
  await requireWritePageSession("/cars");
  return (
    <div>
      <PageHeader title="Add Vehicle" subtitle="Add a vehicle entry to the Cars directory." />
      <CarFormClient mode="create" />
    </div>
  );
}
