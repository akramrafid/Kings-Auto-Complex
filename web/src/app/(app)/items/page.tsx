import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listItems } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { ItemsTableClient } from "./items-table-client";

export const metadata = { title: "Parts & Items" };

export default async function ItemsListPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const db = await getDb();
  const items = await listItems(db, search);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Parts & Items Catalog"
        subtitle="Manage spare parts pricing (cost and charge). Creating an item initializes its stock at 0."
        actions={
          !session.readOnly ? (
            <Link href="/items/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              Add Item
            </Link>
          ) : undefined
        }
      />

      <form method="GET" action="/items" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="item-search" className="sr-only">
          Search items
        </label>
        <input
          id="item-search"
          name="search"
          type="search"
          defaultValue={search}
          placeholder="Search parts by name..."
          className="kac-input kac-input-compact max-w-sm"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {search ? (
          <Link href="/items" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <ItemsTableClient items={items} />
    </div>
  );
}
