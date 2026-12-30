import React from "react";
import Link from "next/link";
import { ListOrdered } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listCarNames, listServices, listStaff } from "@/server/catalog";
import { listDueCollectionsForDate } from "@/server/dues";
import { userRequiresCounterRemovalOtp } from "@/server/removal-otp";
import { getNextMemoId, listRecentSaleIds } from "@/server/sales";
import { loadSheet } from "@/server/sheets";
import { PageHeader } from "@/components/ui/page-header";
import { SaleMemoClient } from "./sale-memo-client";

export const metadata = { title: "New Sale Memo" };

export default async function NewSaleMemoPage() {
  const session = await requireWritePageSession("/sales");
  const db = await getDb();
  const today = todayInDhaka();
  const [nextMemoId, recentSaleIds, todayDueCollections, staff, services, carNames, initialSheet] = await Promise.all([
    getNextMemoId(db),
    listRecentSaleIds(db),
    listDueCollectionsForDate(db, today),
    listStaff(db, { includeArchived: false }),
    listServices(db, { includeArchived: false }),
    listCarNames(db),
    loadSheet(db, "sales"),
  ]);

  return (
    <div>
      <PageHeader
        title="New Sale Memo"
        subtitle="Multi-service counter checkout — marking Cash, bKash, Nagad, Card, or Accounts Pay counts sales live while keeping the daily sheet open until closing."
        actions={
          <Link href="/sales?tab=today" className="kac-btn kac-btn-secondary kac-btn-sm">
            <ListOrdered className="h-4 w-4" />
            Today&apos;s Sales
          </Link>
        }
      />

      <SaleMemoClient
        initialDate={today}
        nextMemoId={nextMemoId}
        recentSaleIds={recentSaleIds}
        todayDueCollections={todayDueCollections}
        initialSheet={initialSheet}
        carNames={carNames}
        requireRemovalOtp={userRequiresCounterRemovalOtp(session.username)}
        staff={staff.map((s) => ({ staffId: s.staffId, staffName: s.staffName }))}
        services={services.map((sv) => ({
          serviceId: sv.serviceId,
          serviceName: sv.serviceName,
          serviceCharge: sv.serviceCharge,
        }))}
      />
    </div>
  );
}
