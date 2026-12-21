"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { getDb } from "@/lib/db";
import { createJobcard, deleteJobcard } from "@/server/jobcards";

const jobcardSchema = z.object({
  orderId: z.coerce.number().int().positive().optional(),
  orderDate: z.string().trim().min(1, "Order date is required.").max(100),
  customerName: z.string().trim().max(100).default(""),
  customerAddress: z.string().trim().max(100).default(""),
  customerPhone: z.string().trim().max(100).default(""),
  chassis: z.string().trim().max(100).default(""),
  vehicle: z.string().trim().max(100).default(""),
  modelYear: z.string().trim().max(100).default(""),
  model: z.string().trim().max(100).default(""),
  engine: z.string().trim().max(100).default(""),
  reg: z.string().trim().max(100).default(""),
  engineerName: z.string().trim().max(100).default(""),
  technicianName: z.string().trim().max(100).default(""),
  requests: z.array(
    z.object({
      slNo: z.coerce.number().int().positive(),
      request: z.string().max(100).default(""),
      category: z.string().max(100).default(""),
      charge: z.string().max(100).default(""),
    })
  ),
  diagnoses: z.array(
    z.object({
      slNo: z.coerce.number().int().positive(),
      diagnosisDetail: z.string().max(100).default(""),
      refBy: z.string().max(100).optional(),
      diagnosedBy: z.string().max(100).optional(),
    })
  ),
  materials: z.array(
    z.object({
      slNo: z.coerce.number().int().positive(),
      materialDescription: z.string().max(100).default(""),
      materialQty: z.string().max(100).default(""),
      materialPrice: z.string().max(100).default(""),
      reqDescription: z.string().max(100).default(""),
      reqQty: z.string().max(100).default(""),
      reqSign: z.string().max(100).default(""),
    })
  ),
});

export async function createJobcardAction(
  payload: z.input<typeof jobcardSchema>
): Promise<{ ok: true; orderId: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = jobcardSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check job card fields." };
  }
  try {
    const db = await getDb();
    const res = await createJobcard(db, parsed.data);
    revalidatePath("/");
    revalidatePath("/job-cards");
    revalidatePath("/job-cards/new");
    return { ok: true, orderId: res.orderId };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function deleteJobcardAction(
  orderId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return { ok: false, error: "Invalid order ID." };
  }
  const db = await getDb();
  await deleteJobcard(db, orderId);
  revalidatePath("/");
  revalidatePath("/job-cards");
  return { ok: true };
}
