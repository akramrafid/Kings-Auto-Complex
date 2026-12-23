import React from "react";
import { requireWritePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { EstimateBuilderClient } from "./estimate-client";

export const metadata = { title: "Estimate / Quotation" };

export default async function NewEstimatePage() {
  await requireWritePageSession("/");
  const today = todayInDhaka();

  return (
    <div>
      <PageHeader
        title="Estimate / Quotation"
        subtitle="Printable A4 dealership quotation sheet with auto-growing descriptions and live totals."
      />
      <EstimateBuilderClient today={today} />
    </div>
  );
}
