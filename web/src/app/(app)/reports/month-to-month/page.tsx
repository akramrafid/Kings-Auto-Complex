import React from "react";
import Link from "next/link";
import { requirePageSession } from "@/lib/auth";
import { parseIsoParts, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getMonthToMonthStatement } from "@/server/reports";
import { PageHeader } from "@/components/ui/page-header";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { MonthToMonthClient } from "./m2m-client";

export const metadata = { title: "Month-to-Month Profit Statement" };

const FIRST_YEAR = 2000;

export default async function MonthToMonthPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  await requirePageSession();
  const db = await getDb();
  const today = todayInDhaka();
  const thisYear = parseIsoParts(today).year;
  const asked = Number((await searchParams).year);
  const year = Number.isInteger(asked) && asked >= FIRST_YEAR && asked <= thisYear ? asked : thisYear;
  const data = await getMonthToMonthStatement(db, today, year);

  return (
    <div className="print-sheet">
      <PageHeader
        title={`Month-to-Month Profit Statement ${year}`}
        subtitle={`Each calendar month of ${year}. Set a different range for any month; it is remembered for two weeks.`}
        actions={
          <nav aria-label="Year" className="kac-tablist no-print">
            {[year - 1, year, year + 1]
              .filter((y) => y >= FIRST_YEAR && y <= thisYear)
              .map((y) => (
                <Link
                  key={y}
                  href={`/reports/month-to-month?year=${y}`}
                  aria-current={y === year ? "page" : undefined}
                  className="kac-tab num"
                >
                  {y}
                </Link>
              ))}
          </nav>
        }
      />
      <div className="hidden print:block mb-4">
        <PrintLetterhead documentTitle={`Month-to-Month Profit Statement ${year}`} />
      </div>
      <MonthToMonthClient key={year} rows={data.rows} grandProfit={data.grandProfit} />
    </div>
  );
}
