import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listServices } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { ServicesTableClient } from "./services-table-client";

export const metadata = { title: "Services" };

export default async function ServicesPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const db = await getDb();
  const items = await listServices(db, { includeArchived: true, search });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Workshop Services"
        subtitle="Standard service catalog feeding the counter Sale Memo. Services with sales history are safely deactivated instead of deleted."
        actions={
          !session.readOnly ? (
            <Link href="/services/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              Add Service
            </Link>
          ) : undefined
        }
      />

      <form method="GET" action="/services" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="svc-search" className="sr-only">
          Search services
        </label>
        <input
          id="svc-search"
          name="search"
          type="search"
          defaultValue={search}
          placeholder="Search services..."
          className="kac-input kac-input-compact max-w-sm"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {search ? (
          <Link href="/services" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <ServicesTableClient items={items} />
    </div>
  );
}
