import React from "react";
import Link from "next/link";
import { Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { listDues } from "@/server/dues";
import { PageHeader } from "@/components/ui/page-header";
import { DuesTableClient } from "./dues-client";

export const metadata = { title: "Customer Dues" };

export default async function DuesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const pendingOnly = params.filter === "pending";

  const db = await getDb();
  const data = await listDues(db, { query, pendingOnly });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customer Dues"
        subtitle="Track unpaid and partially paid memos. Every partial collection is dated individually for accurate statements."
        actions={
          <div className="kac-tablist">
            <Link
              href={query ? `/dues?q=${encodeURIComponent(query)}` : "/dues"}
              aria-current={!pendingOnly ? "page" : undefined}
              className="kac-tab"
              style={
                !pendingOnly
                  ? {
                      backgroundColor: "var(--bg-surface)",
                      color: "var(--fg-primary)",
                      boxShadow: "0 1px 3px rgba(17, 18, 20, 0.08)",
                    }
                  : undefined
              }
            >
              Outstanding
            </Link>
            <Link
              href={
                query
                  ? `/dues?filter=pending&q=${encodeURIComponent(query)}`
                  : "/dues?filter=pending"
              }
              aria-current={pendingOnly ? "page" : undefined}
              className="kac-tab"
              style={
                pendingOnly
                  ? {
                      backgroundColor: "var(--bg-surface)",
                      color: "var(--fg-primary)",
                      boxShadow: "0 1px 3px rgba(17, 18, 20, 0.08)",
                    }
                  : undefined
              }
            >
              Pending Only
            </Link>
          </div>
        }
      />

      {/* Search & Outstanding Balance Bar */}
      <div className="kac-sheet p-3.5 flex flex-wrap items-center justify-between gap-4">
        <form method="GET" action="/dues" className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          {pendingOnly ? <input type="hidden" name="filter" value="pending" /> : null}
          <label htmlFor="dues-search" className="sr-only">
            Search dues by mobile, car name, or memo number
          </label>
          <input
            id="dues-search"
            name="q"
            type="search"
            defaultValue={query}
            placeholder="Search by car name, mobile number, or memo #..."
            className="kac-input kac-input-compact max-w-sm"
          />
          <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
            <Search className="h-3.5 w-3.5" />
            Search
          </button>
          {query ? (
            <Link
              href={pendingOnly ? "/dues?filter=pending" : "/dues"}
              className="kac-btn kac-btn-secondary kac-btn-sm h-9"
            >
              Clear
            </Link>
          ) : null}
        </form>

        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
            Total Receivable ({data.totalCount})
          </div>
          <div className="num text-xl font-bold" style={{ color: "var(--status-unpaid-fg)" }}>
            {formatTaka(data.totalOutstanding)}
          </div>
        </div>
      </div>

      <DuesTableClient items={data.items} />
    </div>
  );
}
