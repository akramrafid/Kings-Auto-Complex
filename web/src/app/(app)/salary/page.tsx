import React from "react";
import Link from "next/link";
import { Plus, Search, Users } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listSalaries } from "@/server/salary";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SalaryListClient } from "./salary-list-client";

export const metadata = { title: "Salary Payments" };

export default async function SalaryListPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const db = await getDb();
  const { items, page, totalPages, totalCount } = await listSalaries(db, { query, page: Number(params.page) || 1 });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Salary & Payroll Payments"
        subtitle="Complete payroll ledger searchable by staff name, with period-accurate paid status."
        actions={
          <>
            <Link href="/salary/staff" className="kac-btn kac-btn-secondary kac-btn-sm">
              <Users className="h-4 w-4" />
              Staff Overview
            </Link>
            {!session.readOnly ? (
              <Link href="/salary/pay" className="kac-btn kac-btn-primary kac-btn-sm">
                <Plus className="h-4 w-4" />
                Pay Salary
              </Link>
            ) : null}
          </>
        }
      />

      <form method="GET" action="/salary" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="sal-search" className="sr-only">
          Search salary payments by staff name
        </label>
        <input
          id="sal-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by staff name..."
          className="kac-input kac-input-compact max-w-sm"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {query ? (
          <Link href="/salary" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <SalaryListClient items={items} />
      <Pagination page={page} totalPages={totalPages} totalCount={totalCount} />
    </div>
  );
}
