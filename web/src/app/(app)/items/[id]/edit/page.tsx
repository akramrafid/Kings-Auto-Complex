import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getItemById } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { ItemFormClient } from "../../item-form-client";

export const metadata = { title: "Edit Item" };

export default async function EditItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/items");
  const { id } = await params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) notFound();
  const db = await getDb();
  const item = await getItemById(db, itemId);
  if (!item) notFound();

  return (
    <div>
      <PageHeader title={`Edit Item #${item.itemId}`} subtitle={item.itemName} />
      <ItemFormClient
        mode="edit"
        itemId={item.itemId}
        initialName={item.itemName}
        initialCost={item.itemCost}
        initialCharge={item.itemCharge}
      />
    </div>
  );
}
