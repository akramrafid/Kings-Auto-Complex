import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getServiceById } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { ServiceFormClient } from "../../service-form-client";

export const metadata = { title: "Edit Service" };

export default async function EditServicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/services");
  const { id } = await params;
  const serviceId = Number(id);
  if (!Number.isInteger(serviceId) || serviceId <= 0) notFound();
  const db = await getDb();
  const svc = await getServiceById(db, serviceId);
  if (!svc) notFound();

  return (
    <div>
      <PageHeader title={`Edit Service #${svc.serviceId}`} subtitle={svc.serviceName} />
      <ServiceFormClient
        mode="edit"
        serviceId={svc.serviceId}
        initialName={svc.serviceName}
        initialCharge={svc.serviceCharge}
      />
    </div>
  );
}
