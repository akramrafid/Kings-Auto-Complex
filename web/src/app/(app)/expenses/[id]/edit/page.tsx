import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { formatDateDisplay } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getExpenseById } from "@/server/expenses";
import { PageHeader } from "@/components/ui/page-header";
import { EditExpenseClient } from "./edit-expense-client";

export const metadata = { title: "Edit Expense" };

export default async function EditExpensePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/expenses");
  const { id } = await params;
  const costId = Number(id);
  if (!Number.isInteger(costId) || costId <= 0) notFound();

  const db = await getDb();
  const cost = await getExpenseById(db, costId);
  if (!cost) notFound();

  return (
    <div>
      <PageHeader title={`Edit Expense #${cost.costId}`} subtitle={`Recorded on ${formatDateDisplay(cost.costDate)}`} />
      <EditExpenseClient
        costId={cost.costId}
        costDate={formatDateDisplay(cost.costDate)}
        initialName={cost.costName}
        initialAmount={cost.costAmount}
      />
    </div>
  );
}
