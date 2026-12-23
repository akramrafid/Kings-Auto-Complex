import React from "react";
import Link from "next/link";
import { ListOrdered } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { NewExpenseClient } from "./expense-form-client";

export const metadata = { title: "Add Expenses" };

export default async function NewExpensePage() {
  await requireWritePageSession("/expenses");
  const today = todayInDhaka();

  return (
    <div>
      <PageHeader
        title="Add Shop Expenses"
        subtitle="Enter one or more daily expenses for a single date. Press Enter on the amount box to append a row."
        actions={
          <Link href="/expenses?tab=today" className="kac-btn kac-btn-secondary kac-btn-sm">
            <ListOrdered className="h-4 w-4" />
            Today&apos;s Expenses
          </Link>
        }
      />
      <NewExpenseClient today={today} />
    </div>
  );
}
