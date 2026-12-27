import React from "react";
import Link from "next/link";
import { ListOrdered } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listRecentExpenseIds } from "@/server/expenses";
import { loadSheet } from "@/server/sheets";
import { PageHeader } from "@/components/ui/page-header";
import { NewExpenseClient } from "./expense-form-client";

export const metadata = { title: "Add Expenses" };

export default async function NewExpensePage() {
  await requireWritePageSession("/expenses");
  const today = todayInDhaka();
  const db = await getDb();
  const [recentExpenseIds, initialSheet] = await Promise.all([
    listRecentExpenseIds(db),
    loadSheet(db, "expenses"),
  ]);

  return (
    <div>
      <PageHeader
        title="Add Shop Expenses"
        subtitle="Click Add Row (or press Enter) to record each expense live on Dashboard & Today's Expenses, then click Confirm & Save at closing."
        actions={
          <Link href="/expenses?tab=today" className="kac-btn kac-btn-secondary kac-btn-sm">
            <ListOrdered className="h-4 w-4" />
            Today&apos;s Expenses
          </Link>
        }
      />
      <NewExpenseClient today={today} recentExpenseIds={recentExpenseIds} initialSheet={initialSheet} />
    </div>
  );
}
