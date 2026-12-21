"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import {
  authenticateCredentials,
  changeUserPassword,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSessionRecord,
  recordFailedLogin,
  requireActionSession,
  setSessionCookie,
} from "@/lib/auth";
import { getDb } from "@/lib/db";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username."),
  password: z.string().min(1, "Enter your password."),
  next: z.string().optional(),
});

export interface LoginActionState {
  error: string | null;
}

export async function loginAction(
  _prev: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
    next: formData.get("next") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Enter your username and password." };
  }

  const hdrs = await headers();
  const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const rateKey = `${ip}:${parsed.data.username.toLowerCase()}`;
  const rate = checkLoginRateLimit(rateKey);
  if (!rate.allowed) {
    const mins = Math.ceil(rate.retryAfterSeconds / 60);
    return {
      error: `Too many failed sign-in attempts. Wait ${mins} minute(s) and try again.`,
    };
  }

  const db = getDb();
  const user = authenticateCredentials(db, parsed.data.username, parsed.data.password);
  if (!user) {
    recordFailedLogin(rateKey);
    return { error: "Invalid username or password. Check your credentials and try again." };
  }

  clearLoginRateLimit(rateKey);
  const { token, expiresAt } = createSessionRecord(db, user.id);
  await setSessionCookie(token, expiresAt);

  const nextPath = parsed.data.next?.trim();
  const safeNext =
    nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//") && nextPath !== "/login"
      ? nextPath
      : "/";
  redirect(safeNext);
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/login");
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z.string().min(6, "New password must be at least 6 characters."),
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "New password and confirmation do not match.",
    path: ["confirmPassword"],
  });

export interface PasswordActionState {
  ok: boolean;
  message: string | null;
}

export async function changePasswordAction(
  _prev: PasswordActionState,
  formData: FormData
): Promise<PasswordActionState> {
  const session = await requireActionSession();
  const parsed = passwordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid password input." };
  }

  const db = getDb();
  const result = changeUserPassword(
    db,
    session.id,
    parsed.data.currentPassword,
    parsed.data.newPassword
  );
  if (!result.ok) {
    return { ok: false, message: result.error };
  }

  return { ok: true, message: "Password updated successfully." };
}
