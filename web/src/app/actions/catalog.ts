"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  createCar,
  createItem,
  createService,
  createStaff,
  deleteCar,
  deleteItem,
  deleteServiceSafe,
  deleteStaffSafe,
  setServiceArchived,
  setStaffArchived,
  updateCar,
  updateItem,
  updateService,
  updateStaff,
} from "@/server/catalog";

// Services
const serviceSchema = z.object({
  serviceName: z.string().trim().min(1, "Enter service name.").max(100),
  serviceCharge: z.coerce.number().min(0, "Charge cannot be negative."),
});

export async function createServiceAction(
  payload: z.input<typeof serviceSchema>
): Promise<{ ok: true; serviceId: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = serviceSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid service." };
  }
  const db = await getDb();
  const serviceId = await createService(db, parsed.data);
  revalidatePath("/services");
  revalidatePath("/sales/new");
  return { ok: true, serviceId };
}

export async function updateServiceAction(
  serviceId: number,
  payload: z.input<typeof serviceSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = serviceSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid service." };
  }
  const db = await getDb();
  await updateService(db, serviceId, parsed.data);
  revalidatePath("/");
  revalidatePath("/services");
  revalidatePath("/sales");
  revalidatePath("/sales/new");
  revalidatePath("/dues");
  return { ok: true };
}

export async function deleteServiceAction(
  serviceId: number
): Promise<{ ok: true } | { ok: false; error: string; canArchive?: boolean }> {
  await requireActionSession();
  const db = await getDb();
  const res = await deleteServiceSafe(db, serviceId);
  if (!res.ok) {
    return { ok: false, error: res.error, canArchive: true };
  }
  revalidatePath("/services");
  revalidatePath("/sales/new");
  return { ok: true };
}

export async function toggleServiceArchiveAction(
  serviceId: number,
  archived: boolean
): Promise<{ ok: true }> {
  await requireActionSession();
  const db = await getDb();
  await setServiceArchived(db, serviceId, archived);
  revalidatePath("/services");
  revalidatePath("/sales/new");
  return { ok: true };
}

// Staff
const staffSchema = z.object({
  joinDate: z.string().trim().max(100).default(""),
  staffName: z.string().trim().min(1, "Enter staff name.").max(100),
  fatherName: z.string().trim().max(100).default(""),
  nid: z.string().trim().max(100).default(""),
  address: z.string().trim().min(1, "Enter address.").max(100),
  mobile: z.string().trim().max(100).default(""),
  monthlySalary: z.coerce.number().min(0, "Monthly salary cannot be negative."),
  dutyDays: z.coerce.number().int().min(1).max(31).default(30),
});

export async function createStaffAction(
  payload: z.input<typeof staffSchema>
): Promise<{ ok: true; staffId: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = staffSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid staff details." };
  }
  const db = await getDb();
  const staffId = await createStaff(db, parsed.data);
  revalidatePath("/staff");
  revalidatePath("/sales/new");
  revalidatePath("/salary");
  revalidatePath("/salary/pay");
  revalidatePath("/salary/staff");
  return { ok: true, staffId };
}

export async function updateStaffAction(
  staffId: number,
  payload: z.input<typeof staffSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = staffSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid staff details." };
  }
  const db = await getDb();
  await updateStaff(db, staffId, parsed.data);
  revalidatePath("/staff");
  revalidatePath("/sales/new");
  revalidatePath("/salary");
  revalidatePath("/salary/pay");
  revalidatePath("/salary/staff");
  return { ok: true };
}

export async function deleteStaffAction(
  staffId: number
): Promise<{ ok: true } | { ok: false; error: string; canArchive?: boolean }> {
  await requireActionSession();
  const db = await getDb();
  const res = await deleteStaffSafe(db, staffId);
  if (!res.ok) {
    return { ok: false, error: res.error, canArchive: true };
  }
  revalidatePath("/staff");
  revalidatePath("/sales/new");
  revalidatePath("/salary");
  revalidatePath("/salary/staff");
  return { ok: true };
}

export async function toggleStaffArchiveAction(
  staffId: number,
  archived: boolean
): Promise<{ ok: true }> {
  await requireActionSession();
  const db = await getDb();
  await setStaffArchived(db, staffId, archived);
  revalidatePath("/staff");
  revalidatePath("/sales/new");
  revalidatePath("/salary/pay");
  revalidatePath("/salary/staff");
  return { ok: true };
}

// Items
const itemSchema = z.object({
  itemName: z.string().trim().min(1, "Enter item name.").max(100),
  itemCost: z.coerce.number().min(0, "Item cost cannot be negative."),
  itemCharge: z.coerce.number().min(0, "Item sale charge cannot be negative."),
});

export async function createItemAction(
  payload: z.input<typeof itemSchema>
): Promise<{ ok: true; itemId: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = itemSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid item." };
  }
  const db = await getDb();
  const itemId = await createItem(db, parsed.data);
  revalidatePath("/items");
  revalidatePath("/stock");
  revalidatePath("/stock/move");
  return { ok: true, itemId };
}

export async function updateItemAction(
  itemId: number,
  payload: z.input<typeof itemSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = itemSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid item." };
  }
  const db = await getDb();
  await updateItem(db, itemId, parsed.data);
  revalidatePath("/items");
  revalidatePath("/stock");
  revalidatePath("/stock/move");
  return { ok: true };
}

export async function deleteItemAction(itemId: number): Promise<{ ok: true }> {
  await requireActionSession();
  const db = await getDb();
  await deleteItem(db, itemId);
  revalidatePath("/items");
  revalidatePath("/stock");
  revalidatePath("/stock/move");
  return { ok: true };
}

// Cars
const carSchema = z.object({
  carName: z.string().trim().min(1, "Enter car name.").max(100),
  carColor: z.string().trim().max(100).default(""),
});

export async function createCarAction(
  payload: z.input<typeof carSchema>
): Promise<{ ok: true; carId: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = carSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid car." };
  }
  const db = await getDb();
  const carId = await createCar(db, parsed.data);
  revalidatePath("/cars");
  return { ok: true, carId };
}

export async function updateCarAction(
  carId: number,
  payload: z.input<typeof carSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = carSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid car." };
  }
  const db = await getDb();
  await updateCar(db, carId, parsed.data);
  revalidatePath("/cars");
  return { ok: true };
}

export async function deleteCarAction(carId: number): Promise<{ ok: true }> {
  await requireActionSession();
  const db = await getDb();
  await deleteCar(db, carId);
  revalidatePath("/cars");
  return { ok: true };
}
