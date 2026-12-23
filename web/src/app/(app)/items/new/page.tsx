import React from "react";
import { requireWritePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { ItemFormClient } from "../item-form-client";

export const metadata = { title: "New Item" };

export default async function NewItemPage() {
  await requireWritePageSession("/items");
  return (
    <div>
      <PageHeader
        title="Create Part / Item"
        subtitle="Automatically creates a linked stock entry starting at 0 units."
      />
      <ItemFormClient mode="create" />
    </div>
  );
}
