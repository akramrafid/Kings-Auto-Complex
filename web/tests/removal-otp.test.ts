import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import type { MailPayload } from "@/lib/mailer";
import { maskEmail } from "@/lib/mailer";
import {
  issueRemovalOtp,
  requiresCounterRemovalOtp,
  verifyAndConsumeRemovalOtp,
  type RemovalOtpTarget,
} from "@/server/removal-otp";
import { copyOfAnonDb } from "./anon-db";

let db: Db;
let close: () => Promise<void>;

const SAMPLE_TARGET: RemovalOtpTarget = {
  saleDate: "2026-12-30",
  customerMobile: "01712345678",
  carName: "Toyota Premio",
  color: "Pearl White",
  carReg: "DH-1234",
  serviceNames: "Regular Polish (Sedan)",
  staffNames: "Sajjad (Polish Man)",
  grossTotal: 3500,
  discountAmount: 0,
  amountPaid: 3500,
  paymentStatus: "cash",
};

beforeEach(async () => {
  ({ db, close } = await copyOfAnonDb());
  vi.stubEnv("TURSO_DATABASE_URL", "");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("REMOVAL_OTP_TO", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await close();
});

describe("counter removal email OTP", () => {
  it("requires OTP for both @admin and @rafsun on rows with content, never on blank rows", () => {
    expect(requiresCounterRemovalOtp("admin", SAMPLE_TARGET)).toBe(true);
    expect(requiresCounterRemovalOtp("ADMIN", SAMPLE_TARGET)).toBe(true);
    expect(requiresCounterRemovalOtp("rafsun", SAMPLE_TARGET)).toBe(true);
    expect(requiresCounterRemovalOtp("Rafsun", SAMPLE_TARGET)).toBe(true);
    expect(requiresCounterRemovalOtp("e2e", SAMPLE_TARGET)).toBe(false);

    // Blank accidental rows do not trigger OTP spam for either account
    const blankRow: RemovalOtpTarget = {
      saleDate: "2026-12-30",
      customerMobile: "01",
      carName: "",
      color: "",
      carReg: "",
      serviceNames: "",
      staffNames: "",
      grossTotal: 0,
      discountAmount: 0,
      amountPaid: 0,
      paymentStatus: "unpaid",
    };
    expect(requiresCounterRemovalOtp("admin", blankRow)).toBe(false);
    expect(requiresCounterRemovalOtp("rafsun", blankRow)).toBe(false);
  });

  it("masks recipient emails cleanly and fails closed when Resend env vars are missing", async () => {
    expect(maskEmail("rafsun.owner@gmail.com")).toBe("ra***@gmail.com");
    expect(maskEmail("ab@example.com")).toBe("a***@example.com");

    const res = await issueRemovalOtp(db, {
      username: "admin",
      requestedBy: "Owner (@admin)",
      reason: "Customer cancelled",
      target: SAMPLE_TARGET,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(503);
      expect(res.error).toMatch(/RESEND_API_KEY/);
    }
  });

  it("sends a 6-digit email with car & reason details, binds to the exact row, enforces expiry, attempts, and single use", async () => {
    const sentEmails: MailPayload[] = [];
    const sendEmail = async (payload: MailPayload) => {
      sentEmails.push(payload);
      return { ok: true as const, id: `mail_${sentEmails.length}` };
    };

    const t0 = new Date("2026-12-30T11:30:00.000Z");
    const issued = await issueRemovalOtp(db, {
      username: "admin",
      requestedBy: "Counter (@admin)",
      reason: "Customer left before wash",
      target: SAMPLE_TARGET,
      now: t0,
      sendEmail,
      recipientsOverride: ["rafsun.owner@gmail.com"],
    });

    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.maskedTo).toBe("ra***@gmail.com");
    expect(issued.expiresInSeconds).toBe(300);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toEqual(["rafsun.owner@gmail.com"]);
    expect(sentEmails[0]!.text).toContain("Toyota Premio");
    expect(sentEmails[0]!.text).toContain("Customer left before wash");
    expect(sentEmails[0]!.text).toContain("3,500.00");

    const codeMatch = sentEmails[0]!.text.match(/Verification Code:\s*(\d{6})/);
    expect(codeMatch).not.toBeNull();
    const code = codeMatch![1]!;

    // Resend within 25s cooldown is blocked
    const tooSoon = await issueRemovalOtp(db, {
      username: "admin",
      requestedBy: "Counter (@admin)",
      reason: "Customer left before wash",
      target: SAMPLE_TARGET,
      now: new Date(t0.getTime() + 5_000),
      sendEmail,
      recipientsOverride: ["rafsun.owner@gmail.com"],
    });
    expect(tooSoon.ok).toBe(false);
    if (!tooSoon.ok) expect(tooSoon.status).toBe(429);

    // Code cannot be used for a different car / higher bill
    const tampered = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: code,
      target: { ...SAMPLE_TARGET, carName: "Mercedes S500", grossTotal: 25000, amountPaid: 25000 },
      now: new Date(t0.getTime() + 10_000),
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.error).toMatch(/changed/i);

    // Wrong code decrements remaining attempts
    const wrongCode = code === "000000" ? "111111" : "000000";
    const bad = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: wrongCode,
      target: SAMPLE_TARGET,
      now: new Date(t0.getTime() + 15_000),
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/4 attempts remaining/);

    // Expired code (>5m) is rejected
    const expired = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: code,
      target: SAMPLE_TARGET,
      now: new Date(t0.getTime() + 6 * 60 * 1000),
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error).toMatch(/expired/i);

    // Valid code within 5 minutes succeeds (even if background saleId / sheetKey transitioned)
    const ok = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: code,
      target: { ...SAMPLE_TARGET, saleId: 99999, sheetKey: "late-sheet-key" },
      now: new Date(t0.getTime() + 30_000),
    });
    expect(ok).toEqual({ ok: true });

    // Replaying the same code is rejected (single use)
    const replay = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: code,
      target: SAMPLE_TARGET,
      now: new Date(t0.getTime() + 35_000),
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.error).toMatch(/already used/i);
  });

  it("locks out a code after 5 wrong guesses", async () => {
    const sent: MailPayload[] = [];
    const t0 = new Date("2026-12-30T12:00:00.000Z");
    const issued = await issueRemovalOtp(db, {
      username: "admin",
      requestedBy: "Counter (@admin)",
      reason: "Duplicate entry",
      target: SAMPLE_TARGET,
      now: t0,
      sendEmail: async (p) => {
        sent.push(p);
        return { ok: true as const, id: "m1" };
      },
      recipientsOverride: ["owner@gmail.com"],
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const realCode = sent[0]!.text.match(/Verification Code:\s*(\d{6})/)![1]!;
    const wrong = realCode === "123456" ? "654321" : "123456";

    for (let i = 0; i < 5; i++) {
      const r = await verifyAndConsumeRemovalOtp(db, {
        username: "admin",
        otpId: issued.otpId,
        otpCode: wrong,
        target: SAMPLE_TARGET,
        now: new Date(t0.getTime() + 1000 * (i + 1)),
      });
      expect(r.ok).toBe(false);
    }

    // Even the real code is now rejected after 5 failed attempts
    const afterLock = await verifyAndConsumeRemovalOtp(db, {
      username: "admin",
      otpId: issued.otpId,
      otpCode: realCode,
      target: SAMPLE_TARGET,
      now: new Date(t0.getTime() + 10_000),
    });
    expect(afterLock.ok).toBe(false);
    if (!afterLock.ok) expect(afterLock.error).toMatch(/Too many wrong attempts/i);
  });
});
