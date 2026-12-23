import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listCars } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { CarsTableClient } from "./cars-table-client";

export const metadata = { title: "Cars Directory" };

export default async function CarsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const db = await getDb();
  const items = await listCars(db, search);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cars Directory"
        subtitle="Saved vehicle models and colors (now session-protected)."
        actions={
          !session.readOnly ? (
            <Link href="/cars/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              Add Car
            </Link>
          ) : undefined
        }
      />

      <form method="GET" action="/cars" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="car-search" className="sr-only">
          Search cars
        </label>
        <input
          id="car-search"
          name="search"
          type="search"
          defaultValue={search}
          placeholder="Search car name or color..."
          className="kac-input kac-input-compact max-w-sm"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {search ? (
          <Link href="/cars" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <CarsTableClient items={items} />
    </div>
  );
}
