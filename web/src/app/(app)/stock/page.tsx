import React from "react";
import Link from "next/link";
import { ArrowLeftRight, Package, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listStocks } from "@/server/stock";
import { PageHeader } from "@/components/ui/page-header";
import { StockListClient } from "./stock-list-client";

export const metadata = { title: "Stock Register" };

export default async function StockListPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; legacy?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const showOrphans = params.legacy === "show";

  const db = await getDb();
  const { items, orphanCount } = await listStocks(db, { search, showOrphans });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock Register"
        subtitle="Live parts quantities with inline edits, instant search, and Buy/Sell inventory movements."
        actions={
          <>
            <Link href="/items" className="kac-btn kac-btn-secondary kac-btn-sm">
              <Package className="h-4 w-4" />
              Parts Catalog
            </Link>
            {!session.readOnly ? (
              <Link href="/stock/move" className="kac-btn kac-btn-primary kac-btn-sm">
                <ArrowLeftRight className="h-4 w-4" />
                Buy / Sell Stock
              </Link>
            ) : null}
          </>
        }
      />

      <div className="kac-sheet p-3.5 flex flex-wrap items-center justify-between gap-3">
        <form method="GET" action="/stock" className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          {showOrphans ? <input type="hidden" name="legacy" value="show" /> : null}
          <label htmlFor="stock-search" className="sr-only">
            Search stock by item name or quantity
          </label>
          <input
            id="stock-search"
            name="search"
            type="search"
            defaultValue={search}
            placeholder="Search by item name or quantity..."
            className="kac-input kac-input-compact max-w-sm"
          />
          <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
            <Search className="h-3.5 w-3.5" />
            Search
          </button>
          {search ? (
            <Link href="/stock" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
              Clear
            </Link>
          ) : null}
        </form>

        {orphanCount > 0 ? (
          <Link
            href={
              showOrphans
                ? `/stock${search ? `?search=${encodeURIComponent(search)}` : ""}`
                : `/stock?legacy=show${search ? `&search=${encodeURIComponent(search)}` : ""}`
            }
            className="kac-btn kac-btn-secondary kac-btn-sm text-xs"
          >
            {showOrphans
              ? `Hide ${orphanCount} legacy unlinked rows`
              : `Show ${orphanCount} legacy unlinked rows`}
          </Link>
        ) : null}
      </div>

      <StockListClient items={items} />
    </div>
  );
}
