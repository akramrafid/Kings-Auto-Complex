import React from "react";
import { requirePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getMonthToMonthStatement } from "@/server/reports";
import { PageHeader } from "@/components/ui/page-header";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { MonthToMonthClient } from "./m2m-client";

export const metadata = { title: "Month-to-Month Profit Statement" };

export default async function MonthToMonthPage() {
  await requirePageSession();
  const db = await getDb();
  const today = todayInDhaka();
  const data = await getMonthToMonthStatement(db, today);

  return (
    <div className="print-sheet">
      <PageHeader
        title="Month-to-Month Profit Statement"
        subtitle="Each calendar month of this year. Set a different range for any month; it is remembered for two weeks."
      />
      <div className="hidden print:block mb-4">
        <PrintLetterhead documentTitle="Month-to-Month Profit Statement" />
      </div>
      <MonthToMonthClient rows={data.rows} grandProfit={data.grandProfit} />
    </div>
  );
}
