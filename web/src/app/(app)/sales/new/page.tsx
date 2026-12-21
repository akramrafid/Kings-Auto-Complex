import React from "react";
import Link from "next/link";
import { ListOrdered } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listServices, listStaff } from "@/server/catalog";
import { getNextMemoId } from "@/server/sales";
import { PageHeader } from "@/components/ui/page-header";
import { SaleMemoClient } from "./sale-memo-client";

export const metadata = { title: "New Sale Memo" };

export default async function NewSaleMemoPage() {
  await requirePageSession();
  const db = await getDb();
  const today = todayInDhaka();
  const [nextMemoId, staff, services] = await Promise.all([
    getNextMemoId(db),
    listStaff(db, { includeArchived: false }),
    listServices(db, { includeArchived: false }),
  ]);

  return (
    <div>
      <PageHeader
        title="New Sale Memo"
        subtitle="Multi-service counter checkout with automatic service pricing, discount calculation, and due tracking."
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
