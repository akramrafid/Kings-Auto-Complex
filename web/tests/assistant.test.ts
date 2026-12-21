import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { answerWorkshopQuestion } from "@/server/assistant";
import { listDues } from "@/server/dues";
import { calculatePeriodFinancials, getDashboardData } from "@/server/reports";
import { createSaleMemo } from "@/server/sales";
import { copyOfAnonDb } from "./anon-db";

const TODAY = "2026-12-17";

let db: Db;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await copyOfAnonDb());
  vi.stubEnv("TURSO_DATABASE_URL", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await close();
});

describe("deterministic workshop assistant (zero-AI)", () => {
  it("answers today's summary in English and Banglish matching exact dashboard numbers", async () => {
    const dash = await getDashboardData(db, TODAY);
    const en = await answerWorkshopQuestion(db, "Today's summary", TODAY);
    const bn = await answerWorkshopQuestion(db, "ajker hisab", TODAY);

    expect(en.intent).toBe("today_summary");
    expect(bn.intent).toBe("today_summary");
    expect(en.metrics?.some((m) => m.value === formatTaka(dash.todaySales))).toBe(true);
    expect(en.metrics?.some((m) => m.value === formatTaka(dash.todayProfit))).toBe(true);
    expect(en.paymentMix).toEqual(dash.todayByStatus);
  });

  it("answers explicit month and last-month profit statements accurately", async () => {
    const novFin = await calculatePeriodFinancials(db, "2026-11-01", "2026-11-30");
    const novReply = await answerWorkshopQuestion(db, "Nov 2026 profit", TODAY);
    const lastMonthReply = await answerWorkshopQuestion(db, "last month profit", TODAY);

    expect(novReply.intent).toBe("period_profit");
    expect(lastMonthReply.intent).toBe("period_profit");
    expect(novReply.metrics?.some((m) => m.value === formatTaka(novFin.profit))).toBe(true);
    expect(lastMonthReply.metrics?.some((m) => m.value === formatTaka(novFin.profit))).toBe(true);
  });

  it("answers dues in Banglish and English matching live listDues totals", async () => {
    const dues = await listDues(db);
    const reply = await answerWorkshopQuestion(db, "baki koto", TODAY);

    expect(reply.intent).toBe("dues_summary");
    expect(reply.metrics?.some((m) => m.value === formatTaka(dues.totalOutstanding))).toBe(true);
    expect(reply.actions?.[0]?.href).toBe("/dues");
  });

  it("looks up specific memo numbers and Bangladesh mobile numbers directly", async () => {
    const saved = await createSaleMemo(db, {
      saleDate: TODAY,
      rows: [
        {
          staffId: 7,
          customerMobile: "01712345678",
          carName: "Toyota Crown",
          color: "pearl",
          carReg: "Chatto-Metro-Ga 12-9999",
          serviceId: 7,
          grossTotal: 1500,
          discountPercent: 0,
          amountPaid: 1000,
          paymentStatus: "nagad",
        },
      ],
    });

    const memoReply = await answerWorkshopQuestion(db, `memo #${saved.memoId}`, TODAY);
    expect(memoReply.intent).toBe("memo_lookup");
    expect(memoReply.message).toContain("Toyota Crown");
    expect(memoReply.metrics?.some((m) => m.value === formatTaka(1000))).toBe(true);
    expect(memoReply.metrics?.some((m) => m.label === "Due Remaining" && m.value === formatTaka(500))).toBe(true);

    const mobileReply = await answerWorkshopQuestion(db, "01712345678", TODAY);
    expect(mobileReply.intent).toBe("mobile_lookup");
    expect(mobileReply.message).toContain("Toyota Crown");
  });

  it("answers payment mix, 12-month trend, payroll, inventory, and service pricing", async () => {
    const pay = await answerWorkshopQuestion(db, "bkash nagad credit card today", TODAY);
    expect(pay.intent).toBe("payment_breakdown");
    expect(pay.paymentMix).toBeDefined();

    const annual = await answerWorkshopQuestion(db, "12-month profit trend", TODAY);
    expect(annual.intent).toBe("annual_trend");
    expect(annual.metrics?.length).toBeGreaterThanOrEqual(3);

    const payroll = await answerWorkshopQuestion(db, "salary status", TODAY);
    expect(payroll.intent).toBe("salary_overview");

    const stock = await answerWorkshopQuestion(db, "zero-stock parts", TODAY);
    expect(stock.intent).toBe("zero_stock");

    const services = await answerWorkshopQuestion(db, "wash price", TODAY);
    expect(services.intent).toBe("services_list");
    expect((services.items?.length ?? 0) > 0).toBe(true);

    const mechSales = await answerWorkshopQuestion(db, "Mechanical Service sales", TODAY);
    expect(mechSales.intent).toBe("sales_by_service");
    expect(mechSales.title).toContain("Mechanical Service");
    expect((mechSales.items?.length ?? 0) > 0).toBe(true);

    const modalMay = await answerWorkshopQuestion(db, "May I see today's summary?", TODAY);
    expect(modalMay.intent).toBe("today_summary");

    const pastSales = await answerWorkshopQuestion(db, "Past sales last month", TODAY);
    expect(pastSales.intent).toBe("sales_range");

    const bkashMonth = await answerWorkshopQuestion(db, "bKash last month", TODAY);
    expect(bkashMonth.intent).toBe("payment_breakdown");
    expect(bkashMonth.title).toContain("Last Month");
  });

  it("provides step-by-step how-to guides and falls back cleanly to universal search", async () => {
    const shortcuts = await answerWorkshopQuestion(db, "keyboard shortcuts", TODAY);
    expect(shortcuts.intent).toBe("guide_shortcuts");
    expect((shortcuts.steps?.length ?? 0) >= 3).toBe(true);

    const jobcardGuide = await answerWorkshopQuestion(db, "kivabe job card banabo", TODAY);
    expect(jobcardGuide.intent).toBe("guide_jobcard");
    expect(jobcardGuide.actions?.some((a) => a.href === "/job-cards/new")).toBe(true);

    const fallbackSearch = await answerWorkshopQuestion(db, "Corolla", TODAY);
    expect(fallbackSearch.intent).toBe("universal_search");
    expect((fallbackSearch.items?.length ?? 0) > 0).toBe(true);

    const unknown = await answerWorkshopQuestion(db, "zzzzqqqq9999", TODAY);
    expect(unknown.intent).toBe("fallback");
    expect((unknown.followUps?.length ?? 0) > 0).toBe(true);
  });
});
