import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listJobcards } from "@/server/jobcards";
import { PageHeader } from "@/components/ui/page-header";
import { JobcardListClient } from "./jobcard-list-client";

export const metadata = { title: "Job Cards" };

export default async function JobcardsListPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const db = await getDb();
  const items = await listJobcards(db, query);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Workshop Job Cards"
        subtitle="Customer intake orders, inspection notes, and store/workshop parts requisitions."
        actions={
          !session.readOnly ? (
            <Link href="/job-cards/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              New Job Card
            </Link>
          ) : undefined
        }
      />

      <form method="GET" action="/job-cards" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
        <label htmlFor="jc-search" className="sr-only">
          Search job cards by order ID or customer name
        </label>
        <input
          id="jc-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by Order ID, customer name, phone, or vehicle reg..."
          className="kac-input kac-input-compact max-w-md"
        />
        <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
          <Search className="h-3.5 w-3.5" />
          Search
        </button>
        {query ? (
          <Link href="/job-cards" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
            Clear
          </Link>
        ) : null}
      </form>

      <JobcardListClient items={items} />
    </div>
  );
}
