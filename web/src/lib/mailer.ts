/**
 * Lightweight Resend email sender (zero external packages, works on Vercel & local Node 24).
 */

export interface MailPayload {
  to: string[];
  subject: string;
  html: string;
  text: string;
}

export type SendEmailFn = (payload: MailPayload) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseRecipientList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter((item) => EMAIL_RE.test(item));
}

export function getRemovalOtpConfig(): {
  apiKey: string;
  recipients: string[];
  from: string;
} | null {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const recipients = parseRecipientList(process.env.REMOVAL_OTP_TO);
  const from =
    process.env.RESEND_FROM?.trim() || "Kings Auto Complex <onboarding@resend.dev>";
  if (!apiKey || recipients.length === 0) return null;
  return { apiKey, recipients, from };
}

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const visible = local.length <= 2 ? local[0] ?? "*" : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function maskRecipientList(recipients: string[]): string {
  return recipients.map(maskEmail).join(", ");
}

export async function sendViaResend(payload: MailPayload): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const cfg = getRemovalOtpConfig();
  if (!cfg) {
    return {
      ok: false,
      error: "Email verification is not configured yet. Add RESEND_API_KEY and REMOVAL_OTP_TO in environment variables.",
    };
  }

  let resp: Response;
  try {
    resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: cfg.from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });
  } catch {
    return {
      ok: false,
      error: "Could not reach email service (Resend). Check internet connection and try again.",
    };
  }

  const data = (await resp.json().catch(() => null)) as
    | { id?: string; message?: string; error?: { message?: string } }
    | null;

  if (!resp.ok) {
    const detail = data?.message || data?.error?.message || `HTTP ${resp.status}`;
    return {
      ok: false,
      error: `Email service refused the message (${detail}). Check RESEND_API_KEY and REMOVAL_OTP_TO.`,
    };
  }

  return { ok: true, id: data?.id ?? "sent" };
}
