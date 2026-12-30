import crypto from "node:crypto";
import Decimal from "decimal.js";
import { SHOP_INFO } from "@/lib/constants";
import { formatDateDisplay, nowTimeInDhaka, todayInDhaka } from "@/lib/dates";
import type { Db } from "@/lib/db";
import { formatTaka, toDecimal, toMoneyString } from "@/lib/money";
import {
  getRemovalOtpConfig,
  maskRecipientList,
  sendViaResend,
  type SendEmailFn,
} from "@/lib/mailer";

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_RATE_LIMIT = 5;
const OTP_RESEND_COOLDOWN_MS = 25 * 1000;

export interface RemovalOtpTarget {
  saleDate: string;
  saleId?: number | null;
  sheetKey?: string | null;
  customerMobile?: string;
  carName?: string;
  color?: string;
  carReg?: string;
  serviceNames?: string;
  staffNames?: string;
  grossTotal?: string | number;
  discountAmount?: string | number;
  amountPaid?: string | number;
  paymentStatus?: string;
}

const OTP_REQUIRED_USERS = new Set(["admin", "rafsun"]);

/** Accounts that require an owner email OTP before removing filled counter rows. */
export function userRequiresCounterRemovalOtp(username: string): boolean {
  return OTP_REQUIRED_USERS.has(username.trim().toLowerCase());
}

/**
 * True when removing this row from New Sale Memo requires an owner email OTP.
 * Both @admin and @rafsun require email verification for any non-blank row.
 */
export function requiresCounterRemovalOtp(username: string, target: RemovalOtpTarget): boolean {
  if (!userRequiresCounterRemovalOtp(username)) return false;
  const mobile = (target.customerMobile ?? "").trim();
  const hasContent = Boolean(
    (target.saleId && target.saleId > 0) ||
      (target.carName ?? "").trim() ||
      (target.color ?? "").trim() ||
      (target.carReg ?? "").trim() ||
      (target.serviceNames ?? "").trim() ||
      (target.staffNames ?? "").trim() ||
      (mobile && mobile !== "01") ||
      toDecimal(target.grossTotal ?? 0).gt(0) ||
      toDecimal(target.amountPaid ?? 0).gt(0)
  );
  return hasContent;
}

export function computeRemovalTargetHash(target: RemovalOtpTarget): string {
  const canonical = JSON.stringify({
    saleDate: target.saleDate.trim(),
    customerMobile: (target.customerMobile ?? "").trim(),
    carName: (target.carName ?? "").trim().toLowerCase(),
    color: (target.color ?? "").trim().toLowerCase(),
    carReg: (target.carReg ?? "").trim().toLowerCase(),
    serviceNames: (target.serviceNames ?? "").trim().toLowerCase(),
    staffNames: (target.staffNames ?? "").trim().toLowerCase(),
    grossTotal: toMoneyString(toDecimal(target.grossTotal ?? 0)),
    discountAmount: toMoneyString(toDecimal(target.discountAmount ?? 0)),
    amountPaid: toMoneyString(toDecimal(target.amountPaid ?? 0)),
    paymentStatus: (target.paymentStatus ?? "unpaid").trim().toLowerCase(),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function hashOtpCode(code: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
  return `${salt}$${digest}`;
}

function verifyOtpCodeHash(code: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actual = crypto.createHash("sha256").update(`${salt}:${code}`).digest();
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildOtpEmail(input: {
  code: string;
  requestedBy: string;
  reason: string;
  target: RemovalOtpTarget;
  now: Date;
}): { subject: string; html: string; text: string } {
  const car = input.target.carName?.trim() || "Unnamed Vehicle";
  const color = input.target.color?.trim();
  const reg = input.target.carReg?.trim();
  const vehicleLine = [car, color, reg].filter(Boolean).join(" · ");
  const services = input.target.serviceNames?.trim() || "—";
  const staff = input.target.staffNames?.trim() || "—";
  const gross = toDecimal(input.target.grossTotal ?? 0);
  const disc = toDecimal(input.target.discountAmount ?? 0);
  const net = Decimal.max(0, gross.minus(disc));
  const paid = toDecimal(input.target.amountPaid ?? 0);
  const status = (input.target.paymentStatus ?? "unpaid").toUpperCase();
  const bdDate = formatDateDisplay(todayInDhaka(input.now));
  const bdTime = nowTimeInDhaka(input.now);

  const subject = `[${SHOP_INFO.name}] Removal Code: ${input.code} — ${car} (${formatTaka(net)})`;

  const text = [
    `${SHOP_INFO.name} — Row Removal Verification Code`,
    ``,
    `Verification Code: ${input.code}`,
    `Valid for 5 minutes (single use).`,
    ``,
    `Requested by: ${input.requestedBy}`,
    `Time (BD): ${bdDate} at ${bdTime}`,
    `Sale Date: ${formatDateDisplay(input.target.saleDate)}`,
    `Vehicle: ${vehicleLine}`,
    `Service(s): ${services}`,
    `Staff: ${staff}`,
    `Bill Total: ${formatTaka(net)} (Paid: ${formatTaka(paid)} · ${status})`,
    `Reason: ${input.reason}`,
    ``,
    `Share this 6-digit code with the counter ONLY if you approve removing this car row.`,
    `Once verified, the entry will be removed from New Sale Memo and logged permanently in Reports -> Removed Data.`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f5f3ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#171512;">
  <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e4dfd5;border-radius:14px;overflow:hidden;">
    <div style="background:#141210;color:#f7f6f2;padding:20px 24px;border-bottom:2px solid #f0be28;">
      <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#f5ca4c;font-weight:700;">
        ${escapeHtml(SHOP_INFO.name)}
      </div>
      <div style="font-size:18px;font-weight:700;margin-top:4px;">
        Row Removal Approval Required
      </div>
      <div style="font-size:12px;color:#b5b2a8;margin-top:4px;">
        ${escapeHtml(bdDate)} · ${escapeHtml(bdTime)} (Bangladesh Time)
      </div>
    </div>

    <div style="padding:24px;">
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#3d3a34;">
        <strong>${escapeHtml(input.requestedBy)}</strong> requested to remove a car entry from <strong>New Sale Memo</strong>.
      </p>

      <div style="background:#fbf8ef;border:1px solid #edd999;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#8a6200;">
          6-Digit Verification Code
        </div>
        <div style="font-size:34px;font-weight:800;letter-spacing:0.24em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#141210;margin-top:6px;">
          ${escapeHtml(input.code)}
        </div>
        <div style="font-size:12px;color:#6b655b;margin-top:6px;">
          Expires in 5 minutes · Locked to this exact entry
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <tr>
          <td style="padding:7px 0;color:#6b655b;width:120px;border-bottom:1px solid #eeeae2;">Vehicle</td>
          <td style="padding:7px 0;font-weight:600;border-bottom:1px solid #eeeae2;">${escapeHtml(vehicleLine)}</td>
        </tr>
        <tr>
          <td style="padding:7px 0;color:#6b655b;border-bottom:1px solid #eeeae2;">Service(s)</td>
          <td style="padding:7px 0;font-weight:600;border-bottom:1px solid #eeeae2;">${escapeHtml(services)}</td>
        </tr>
        <tr>
          <td style="padding:7px 0;color:#6b655b;border-bottom:1px solid #eeeae2;">Staff</td>
          <td style="padding:7px 0;border-bottom:1px solid #eeeae2;">${escapeHtml(staff)}</td>
        </tr>
        <tr>
          <td style="padding:7px 0;color:#6b655b;border-bottom:1px solid #eeeae2;">Bill / Paid</td>
          <td style="padding:7px 0;font-weight:700;border-bottom:1px solid #eeeae2;">${escapeHtml(formatTaka(net))} <span style="font-weight:400;color:#6b655b;">(Paid: ${escapeHtml(formatTaka(paid))} · ${escapeHtml(status)})</span></td>
        </tr>
        <tr>
          <td style="padding:7px 0;color:#6b655b;border-bottom:1px solid #eeeae2;">Sale Date</td>
          <td style="padding:7px 0;border-bottom:1px solid #eeeae2;">${escapeHtml(formatDateDisplay(input.target.saleDate))}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#b91c1c;font-weight:700;">Reason</td>
          <td style="padding:8px 0;color:#b91c1c;font-weight:600;">${escapeHtml(input.reason)}</td>
        </tr>
      </table>

      <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#6b655b;">
        Only share this code if you approve removing this car row. If you did not expect this request, ignore this email — the row will stay intact.
      </p>
    </div>
  </div>
</body>
</html>`;

  return { subject, html, text };
}

export type IssueRemovalOtpResult =
  | { ok: true; otpId: number; maskedTo: string; expiresInSeconds: number }
  | { ok: false; error: string; status: number };

export async function issueRemovalOtp(
  db: Db,
  input: {
    username: string;
    requestedBy: string;
    reason: string;
    target: RemovalOtpTarget;
    now?: Date;
    sendEmail?: SendEmailFn;
    recipientsOverride?: string[];
  }
): Promise<IssueRemovalOtpResult> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 2) {
    return { ok: false, error: "Please write why you are removing this entry first.", status: 400 };
  }

  const cfg = getRemovalOtpConfig();
  const recipients = input.recipientsOverride ?? cfg?.recipients ?? [];
  const mailer = input.sendEmail ?? sendViaResend;
  if (!input.sendEmail && !cfg) {
    return {
      ok: false,
      error:
        "Email verification is not configured yet. Add RESEND_API_KEY and REMOVAL_OTP_TO in environment variables.",
      status: 503,
    };
  }
  if (recipients.length === 0) {
    return {
      ok: false,
      error: "No owner email is configured in REMOVAL_OTP_TO.",
      status: 503,
    };
  }

  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const cleanUser = input.username.trim().toLowerCase();
  const windowCutoff = new Date(nowMs - OTP_RATE_WINDOW_MS).toISOString();

  // Prune old expired rows (> 24h) and check recent request rate
  const oldCutoff = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  await db.run("DELETE FROM app_removal_otp WHERE expires_at < ?", oldCutoff);

  const recent = await db.all<{ created_at: string }>(
    `SELECT created_at FROM app_removal_otp
     WHERE username = ? AND created_at > ?
     ORDER BY id DESC`,
    cleanUser,
    windowCutoff
  );

  if (recent.length >= OTP_RATE_LIMIT) {
    return {
      ok: false,
      error: "Too many verification emails requested. Wait a few minutes and try again.",
      status: 429,
    };
  }

  if (recent[0]) {
    const lastMs = Date.parse(recent[0].created_at);
    if (!Number.isNaN(lastMs) && nowMs - lastMs < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - (nowMs - lastMs)) / 1000));
      return {
        ok: false,
        error: `Please wait ${waitSec}s before requesting another code.`,
        status: 429,
      };
    }
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const email = buildOtpEmail({
    code,
    requestedBy: input.requestedBy,
    reason: cleanReason,
    target: input.target,
    now,
  });

  const sent = await mailer({
    to: recipients,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
  if (!sent.ok) {
    return { ok: false, error: sent.error, status: 502 };
  }

  const targetHash = computeRemovalTargetHash(input.target);
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const inserted = await db.run(
    `INSERT INTO app_removal_otp (username, target_hash, code_hash, reason, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
    cleanUser,
    targetHash,
    hashOtpCode(code),
    cleanReason.slice(0, 500),
    expiresAt,
    now.toISOString()
  );

  return {
    ok: true,
    otpId: inserted.lastInsertRowid,
    maskedTo: maskRecipientList(recipients),
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
  };
}

export type VerifyRemovalOtpResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

export async function verifyAndConsumeRemovalOtp(
  db: Db,
  input: {
    username: string;
    otpId: number | null | undefined;
    otpCode: string | null | undefined;
    target: RemovalOtpTarget;
    now?: Date;
  }
): Promise<VerifyRemovalOtpResult> {
  const cleanUser = input.username.trim().toLowerCase();
  const cleanCode = (input.otpCode ?? "").replace(/\s+/g, "");
  if (!input.otpId || !Number.isInteger(input.otpId) || input.otpId <= 0 || !/^\d{6}$/.test(cleanCode)) {
    return {
      ok: false,
      error: "Owner email verification code (6 digits) is required before removing this entry.",
      status: 403,
    };
  }

  const row = await db.get<{
    id: number;
    username: string;
    target_hash: string;
    code_hash: string;
    attempts: number;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, username, target_hash, code_hash, attempts, expires_at, used_at
     FROM app_removal_otp
     WHERE id = ? AND username = ?`,
    input.otpId,
    cleanUser
  );

  if (!row) {
    return {
      ok: false,
      error: "Verification code not found. Request a new code.",
      status: 400,
    };
  }
  if (row.used_at) {
    return {
      ok: false,
      error: "This verification code was already used. Request a new code.",
      status: 400,
    };
  }

  const now = input.now ?? new Date();
  if (Date.parse(row.expires_at) <= now.getTime()) {
    return {
      ok: false,
      error: "Verification code expired. Click Resend code to get a fresh one.",
      status: 400,
    };
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      error: "Too many wrong attempts on this code. Request a new verification code.",
      status: 400,
    };
  }

  const expectedTarget = computeRemovalTargetHash(input.target);
  if (row.target_hash !== expectedTarget) {
    return {
      ok: false,
      error: "This car entry changed after the code was sent. Request a fresh verification code.",
      status: 400,
    };
  }

  if (!verifyOtpCodeHash(cleanCode, row.code_hash)) {
    const nextAttempts = row.attempts + 1;
    await db.run("UPDATE app_removal_otp SET attempts = ? WHERE id = ?", nextAttempts, row.id);
    const left = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Incorrect verification code. ${left} ${left === 1 ? "attempt" : "attempts"} remaining.`
          : "Incorrect verification code. Too many tries — request a new code.",
      status: 400,
    };
  }

  // Atomic single-use claim so concurrent requests cannot replay the same code
  const claimed = await db.run(
    "UPDATE app_removal_otp SET used_at = ? WHERE id = ? AND used_at IS NULL",
    now.toISOString(),
    row.id
  );
  if (claimed.changes !== 1) {
    return {
      ok: false,
      error: "This verification code was already used. Request a new code.",
      status: 400,
    };
  }

  return { ok: true };
}
