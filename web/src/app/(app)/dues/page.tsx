import React from "react";
import { requirePageSession } from "@/lib/auth";
import { isDueReference, type DueReference } from "@/lib/constants";
import { getDb } from "@/lib/db";
import { listDues, PAID_DUES_SHOWN } from "@/server/dues";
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
  const fullyPaid = params.filter === "paid";
  const rawRef = params.ref?.trim() ?? "all";
  const reference: ReferenceFilter =
    rawRef === "legacy" ? "legacy" : isDueReference(rawRef) ? rawRef : "all";

  const db = await getDb();
  // Fetch all matching dues once so switching Reference bays (Rafsun, Hamid, Ikti, Karim)
  // is instantaneous with zero extra round-trips or App Router re-suspensions.
  const [open, paid] = await Promise.all([
    listDues(db, { query, reference: "all" }),
    fullyPaid ? listDues(db, { query, fullyPaid, reference: "all" }) : null,
  ]);
  const items = (paid ?? open).items;

  return (
    <div className="space-y-5">
      <DuesTableClient
        key={`${fullyPaid ? "paid" : "all"}:${query}:${reference}`}
        items={items}
        referenceSummaries={open.referenceSummaries}
        legacySummary={open.legacySummary}
        initialReference={reference}
        query={query}
        fullyPaid={fullyPaid}
        olderHidden={fullyPaid && items.length >= PAID_DUES_SHOWN}
      />
    </div>
  );
}
