import React from "react";
import Link from "next/link";
import { ClipboardList } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getNextJobcardOrderId } from "@/server/jobcards";
import { PageHeader } from "@/components/ui/page-header";
import { JobcardBuilderClient } from "./jobcard-builder-client";

export const metadata = { title: "New Job Card" };

export default async function NewJobcardPage() {
  await requireWritePageSession("/job-cards");
  const db = await getDb();
  const nextOrderId = await getNextJobcardOrderId(db);
  const today = todayInDhaka();

  return (
    <div>
      <PageHeader
        title="New Job Card"
        subtitle="Record customer requests, inspection diagnosis, store issues, and workshop requisitions."
        actions={
          <Link href="/job-cards" className="kac-btn kac-btn-secondary kac-btn-sm">
            <ClipboardList className="h-4 w-4" />
            All Job Cards
          </Link>
        }
      />
      <JobcardBuilderClient nextOrderId={nextOrderId} today={today} />
    </div>
  );
}
