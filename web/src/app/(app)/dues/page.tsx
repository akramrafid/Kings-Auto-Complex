import React from "react";
import { requirePageSession } from "@/lib/auth";
import { isDueReference, type DueReference } from "@/lib/constants";
import { getDb } from "@/lib/db";
import { listDues } from "@/server/dues";
import { DuesTableClient } from "./dues-client";

export const metadata = { title: "Counter Dues" };

type ReferenceFilter = DueReference | "legacy" | "all";

export default async function DuesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; ref?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const pendingOnly = params.filter === "pending";
  const rawRef = params.ref?.trim() ?? "all";
  const reference: ReferenceFilter =
    rawRef === "legacy" ? "legacy" : isDueReference(rawRef) ? rawRef : "all";

  const db = await getDb();
  // Fetch all matching dues once so switching Reference bays (Rafsun, Hamid, Ikti, Karim)
  // is instantaneous with zero extra round-trips or App Router re-suspensions.
  const data = await listDues(db, { query, pendingOnly, reference: "all" });

  return (
    <div className="space-y-5">
      <DuesTableClient
        key={`${pendingOnly ? "pending" : "all"}:${query}:${reference}`}
        items={data.items}
        referenceSummaries={data.referenceSummaries}
        legacySummary={data.legacySummary}
        initialReference={reference}
        query={query}
        pendingOnly={pendingOnly}
      />
    </div>
  );
}
