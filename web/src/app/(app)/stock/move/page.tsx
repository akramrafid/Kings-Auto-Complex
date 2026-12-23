import React from "react";
import Link from "next/link";
import { Boxes, Plus } from "@/components/ui/icons";
import { requireWritePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listItems } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { StockMoveClient } from "./stock-move-client";

export const metadata = { title: "Buy / Sell Stock" };

export default async function StockMovePage() {
  await requireWritePageSession("/stock");
  const db = await getDb();
  const items = await listItems(db);

  return (
    <div>
      <PageHeader
        title="Buy / Sell Stock"
        subtitle="Record incoming part purchases or outgoing sales with live quantity verification."
        actions={
          <>
            <Link href="/stock" className="kac-btn kac-btn-secondary kac-btn-sm">
              <Boxes className="h-4 w-4" />
              Stock Register
            </Link>
            <Link href="/items/new" className="kac-btn kac-btn-secondary kac-btn-sm">
              <Plus className="h-4 w-4" />
              New Part / Item
            </Link>
          </>
        }
      />
      <StockMoveClient items={items} />
    </div>
  );
}
