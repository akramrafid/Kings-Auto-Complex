import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listStaff } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { StaffTableClient } from "./staff-table-client";

export const metadata = { title: "Staff Directory" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const db = await getDb();
  const items = await listStaff(db, { includeArchived: true, search });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Directory"
        subtitle="Technicians, workshop sections, salaries, and contact records. Records with history are safely deactivated rather than deleted."
        actions={
          !session.readOnly ? (
            <Link href="/staff/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              Add Staff
            </Link>
          ) : undefined
        }
      />

      <form method="GET" action="/staff" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="staff-search" className="sr-only">
          Search staff by name or mobile
        </label>
        <input
          id="staff-search"
          name="search"
          type="search"
          defaultValue={search}
          placeholder="Search staff by name or mobile..."
          className="kac-input kac-input-compact max-w-sm"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {search ? (
          <Link href="/staff" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <StaffTableClient items={items} />
    </div>
  );
}
