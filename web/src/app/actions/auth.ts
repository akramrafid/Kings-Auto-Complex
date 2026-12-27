"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  authenticateCredentials,
  changeUserPassword,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSessionRecord,
  getSession,
  loginAttemptKey,
  recordFailedLogin,
  requireActionSession,
  safeNextPath,
  setSessionCookie,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isMobileOrTabletHeaders } from "@/lib/device";
import { getOpenCounterMemos } from "@/server/sales";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username.").max(100, "Username is too long."),
  password: z.string().min(1, "Enter your password.").max(128, "Password is too long."),
  next: z.string().optional(),
  touchOnly: z.literal("1").optional().catch(undefined),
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
    touchOnly: formData.get("touchOnly") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Enter your username and password." };
  }

  const key = await loginAttemptKey(parsed.data.username);
  const db = await getDb();
  const rate = await checkLoginRateLimit(db, key);
  if (!rate.allowed) {
    const mins = Math.ceil(rate.retryAfterSeconds / 60);
    return {
      error: `Too many failed sign-in attempts. Wait ${mins} minute(s) and try again.`,
    };
  }

  const user = await authenticateCredentials(db, parsed.data.username, parsed.data.password);
  if (!user) {
    await recordFailedLogin(db, key);
    return { error: "Invalid username or password. Check your credentials and try again." };
  }

  await clearLoginRateLimit(db, key);
  // A phone set to "Desktop site" sends a PC's headers, so the sign-in page also says when there is no mouse
  const isPhone = parsed.data.touchOnly === "1" || isMobileOrTabletHeaders(await headers());
  const readOnly = !user.allowMobileWrite && isPhone;
  const { token, expiresAt } = await createSessionRecord(db, user.id, { readOnly });
  await setSessionCookie(token, expiresAt);

  redirect(safeNextPath(parsed.data.next));
}

export async function logoutAction(): Promise<{ ok: false; error: string } | void> {
  const session = await getSession();
  if (!session?.readOnly) {
    const db = await getDb();
    const openMemos = await getOpenCounterMemos(db);
    if (openMemos.length > 0) {
      const totalRows = openMemos.reduce((sum, m) => sum + m.rowCount, 0);
      return {
        ok: false,
        error: `Cannot sign out yet: ${totalRows} live counter row${totalRows === 1 ? "" : "s"} in Memo #${openMemos[0]!.memoId} have not been closed with Confirm & Save. Open New Sale Memo and click Confirm & Save first.`,
      };
    }
  }
  await clearSessionCookie();
  redirect("/login");
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password.").max(128),
    newPassword: z.string().min(1, "Enter a new password.").max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(1, "Confirm your new password.").max(128),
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

  const db = await getDb();
  const result = await changeUserPassword(
    db,
    session.id,
    parsed.data.currentPassword,
    parsed.data.newPassword
  );
  if (!result.ok) {
    return { ok: false, message: result.error };
  }

  const { token, expiresAt } = await createSessionRecord(db, session.id); // every session ended; keep this browser in
  await setSessionCookie(token, expiresAt);
  return { ok: true, message: "Password updated. Every other browser has been signed out." };
}
