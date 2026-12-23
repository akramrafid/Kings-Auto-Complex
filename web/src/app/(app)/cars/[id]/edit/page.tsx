import React from "react";
import { notFound } from "next/navigation";
import { requireWritePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getCarById } from "@/server/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { CarFormClient } from "../../car-form-client";

export const metadata = { title: "Edit Car" };

export default async function EditCarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireWritePageSession("/cars");
  const { id } = await params;
  const carId = Number(id);
  if (!Number.isInteger(carId) || carId <= 0) notFound();
  const db = await getDb();
  const car = await getCarById(db, carId);
  if (!car) notFound();

  return (
    <div>
      <PageHeader title={`Edit Car #${car.carId}`} subtitle={car.carName} />
      <CarFormClient
        mode="edit"
        carId={car.carId}
        initialName={car.carName}
        initialColor={car.carColor}
      />
    </div>
  );
}
