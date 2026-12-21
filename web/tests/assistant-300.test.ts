import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import { answerWorkshopQuestion } from "@/server/assistant";
import { createCar, createItem } from "@/server/catalog";
import { createJobcard } from "@/server/jobcards";
import { createSaleMemo } from "@/server/sales";
import { buyStock } from "@/server/stock";
import { copyOfAnonDb } from "./anon-db";

const TODAY = "2026-12-17";

interface QuestionCase {
  category: string;
  q: string;
  expected: string | string[];
}

let db: Db;
let close: () => Promise<void>;
let seededMemoId: number;
let seededOrderId: number;

beforeAll(async () => {
  ({ db, close } = await copyOfAnonDb());
  vi.stubEnv("TURSO_DATABASE_URL", "");

  // Seed deterministic fixtures across parts, cars, memos, and job cards so every module has live rows
  const oilFilterId = await createItem(db, { itemName: "Oil Filter", itemCost: 350, itemCharge: 550 });
  const brakePadId = await createItem(db, { itemName: "Brake Pad", itemCost: 1200, itemCharge: 1850 });
  await createItem(db, { itemName: "Spark Plug", itemCost: 220, itemCharge: 400 }); // 0 stock
  await buyStock(db, { itemId: oilFilterId, quantity: 14 });
  await buyStock(db, { itemId: brakePadId, quantity: 2 }); // low stock (1-3 units)

  await createCar(db, { carName: "Toyota Noah", carColor: "Pearl" });
  await createCar(db, { carName: "Honda Vezel", carColor: "Black" });

  const memo = await createSaleMemo(db, {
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
  seededMemoId = memo.memoId;

  const jc = await createJobcard(db, {
    orderDate: TODAY,
    customerName: "Tariqul Islam",
    customerAddress: "Agrabad, Chattogram",
    customerPhone: "01819001122",
    chassis: "ZRR80-123456",
    vehicle: "Toyota Noah",
    modelYear: "2019",
    model: "Si WxB",
    engine: "3ZR-FAE",
    reg: "Chatto-Metro-Cha 51-2026",
    engineerName: "Sumon Sarkar",
    technicianName: "Fahim Chowdhury",
    requests: [{ slNo: 1, request: "Full Hybrid Battery Inspection", category: "Hybrid", charge: "2500" }],
    diagnoses: [{ slNo: 1, diagnosisDetail: "Cell block 4 voltage drop", refBy: "OBD", diagnosedBy: "Sumon" }],
    materials: [],
  });
  seededOrderId = jc.orderId;
}, 30_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await close();
});

function build300Questions(memoId: number, orderId: number): QuestionCase[] {
  return [
    // =========================================================================
    // 1. Today's Summary & Daily Counter (25)
    // =========================================================================
    { category: "Today Summary", q: "Today's summary", expected: "today_summary" },
    { category: "Today Summary", q: "today summary", expected: "today_summary" },
    { category: "Today Summary", q: "ajker hisab", expected: "today_summary" },
    { category: "Today Summary", q: "ajker hishab dekhao", expected: "today_summary" },
    { category: "Today Summary", q: "ajker lav koto", expected: "today_summary" },
    { category: "Today Summary", q: "aaj koto labh hoise", expected: "today_summary" },
    { category: "Today Summary", q: "How much profit did we make today?", expected: "today_summary" },
    { category: "Today Summary", q: "What is today's net profit?", expected: "today_summary" },
    { category: "Today Summary", q: "today net income", expected: "today_summary" },
    { category: "Today Summary", q: "daily summary", expected: "today_summary" },
    { category: "Today Summary", q: "daily profit status", expected: "today_summary" },
    { category: "Today Summary", q: "counter snapshot today", expected: "today_summary" },
    { category: "Today Summary", q: "dashboard overview", expected: "today_summary" },
    { category: "Today Summary", q: "today's report", expected: "today_summary" },
    { category: "Today Summary", q: "current day ledger", expected: "today_summary" },
    { category: "Today Summary", q: "so far today profit", expected: "today_summary" },
    { category: "Today Summary", q: "ajker din er hisabnikash", expected: "today_summary" },
    { category: "Today Summary", q: "did we make money today", expected: "today_summary" },
    { category: "Today Summary", q: "today profit or loss", expected: "today_summary" },
    { category: "Today Summary", q: "today's bottom line", expected: "today_summary" },
    { category: "Today Summary", q: "today earnings", expected: "today_summary" },
    { category: "Today Summary", q: "today sumary", expected: "today_summary" }, // typo
    { category: "Today Summary", q: "todays proft", expected: "today_summary" }, // typo
    { category: "Today Summary", q: "dashbord status", expected: "today_summary" }, // typo
    { category: "Today Summary", q: "ajker loksan naki lav", expected: "today_summary" },

    // =========================================================================
    // 2. Period Profits & Audited Statements (25)
    // =========================================================================
    { category: "Period Profit", q: "Yesterday's profit", expected: "period_profit" },
    { category: "Period Profit", q: "gotokal er hisab", expected: "period_profit" },
    { category: "Period Profit", q: "previous day summary", expected: "period_profit" },
    { category: "Period Profit", q: "day before profit", expected: "period_profit" },
    { category: "Period Profit", q: "Last 7 days profit", expected: "period_profit" },
    { category: "Period Profit", q: "past week summary", expected: "period_profit" },
    { category: "Period Profit", q: "this week net income", expected: "period_profit" },
    { category: "Period Profit", q: "weekly report", expected: "period_profit" },
    { category: "Period Profit", q: "shoptaho lav koto", expected: "period_profit" },
    { category: "Period Profit", q: "This month profit", expected: "period_profit" },
    { category: "Period Profit", q: "ei mash profit koto", expected: "period_profit" },
    { category: "Period Profit", q: "MTD statement", expected: "period_profit" },
    { category: "Period Profit", q: "current month net profit", expected: "period_profit" },
    { category: "Period Profit", q: "What is our profit margin this month?", expected: "period_profit" },
    { category: "Period Profit", q: "monthly statement", expected: "period_profit" },
    { category: "Period Profit", q: "Last month profit", expected: "period_profit" },
    { category: "Period Profit", q: "goto mash er hisab", expected: "period_profit" },
    { category: "Period Profit", q: "previous month statement", expected: "period_profit" },
    { category: "Period Profit", q: "Nov 2026 profit", expected: "period_profit" },
    { category: "Period Profit", q: "November statement", expected: "period_profit" },
    { category: "Period Profit", q: "October 2026 profit", expected: "period_profit" },
    { category: "Period Profit", q: "September profit summary", expected: "period_profit" },
    { category: "Period Profit", q: "2026-12-16 profit", expected: "period_profit" },
    { category: "Period Profit", q: "this month proft", expected: "period_profit" }, // typo
    { category: "Period Profit", q: "last month statemnt", expected: "period_profit" }, // typo

    // =========================================================================
    // 3. Month Comparisons & 12-Month Performance Trends (25)
    // =========================================================================
    { category: "Comparisons & Trends", q: "Compare this month vs last month", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "this month versus last month", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "month comparison", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "compare months", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "month over month growth", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "MoM comparison", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "Are we doing better than last month?", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "compared to last month", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "compare with last month", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "sales growth this month", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "profit growth", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "this month vs previous", expected: "compare_month" },
    { category: "Comparisons & Trends", q: "12-month profit trend", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "twelve month performance", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "annual profit trend", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "yearly summary", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "full year profit", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "month to month report", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "bimonthly comparison", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "profit trajectory", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "Best month this year", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "most profitable month", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "shobcheye beshi lav kon mashe", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "worst month", expected: "annual_trend" },
    { category: "Comparisons & Trends", q: "lowest profit month", expected: "annual_trend" },

    // =========================================================================
    // 4. Payment Channels (Cash, bKash, Nagad, Credit/Debit Card) (25)
    // =========================================================================
    { category: "Payments", q: "Today's payment breakdown", expected: "payment_breakdown" },
    { category: "Payments", q: "settlement mix today", expected: "payment_breakdown" },
    { category: "Payments", q: "payment mix", expected: "payment_breakdown" },
    { category: "Payments", q: "payment methods today", expected: "payment_breakdown" },
    { category: "Payments", q: "payment channels breakdown", expected: "payment_breakdown" },
    { category: "Payments", q: "mobile banking today", expected: "payment_breakdown" },
    { category: "Payments", q: "MFS collection today", expected: "payment_breakdown" },
    { category: "Payments", q: "cash vs bkash today", expected: "payment_breakdown" },
    { category: "Payments", q: "accepted payment methods", expected: "payment_breakdown" },
    { category: "Payments", q: "unpaid without due today", expected: "payment_breakdown" },
    { category: "Payments", q: "bKash today", expected: "payment_breakdown" },
    { category: "Payments", q: "how much bkash did we get today", expected: "payment_breakdown" },
    { category: "Payments", q: "ajker bikash koto", expected: "payment_breakdown" },
    { category: "Payments", q: "bksh today", expected: "payment_breakdown" }, // typo
    { category: "Payments", q: "Nagad today", expected: "payment_breakdown" },
    { category: "Payments", q: "how much nagad collection", expected: "payment_breakdown" },
    { category: "Payments", q: "ajker nogod koto", expected: "payment_breakdown" },
    { category: "Payments", q: "ngad today", expected: "payment_breakdown" }, // typo
    { category: "Payments", q: "Credit card today", expected: "payment_breakdown" },
    { category: "Payments", q: "debit card payments today", expected: "payment_breakdown" },
    { category: "Payments", q: "POS card today", expected: "payment_breakdown" },
    { category: "Payments", q: "visa mastercard collection", expected: "payment_breakdown" },
    { category: "Payments", q: "Cash collected today", expected: "payment_breakdown" },
    { category: "Payments", q: "how much cash in drawer today", expected: "payment_breakdown" },
    { category: "Payments", q: "bkash nagad and card today", expected: "payment_breakdown" },

    // =========================================================================
    // 5. Customer Dues (baki, pending, biggest debtor) (25)
    // =========================================================================
    { category: "Customer Dues", q: "Pending dues", expected: "dues_summary" },
    { category: "Customer Dues", q: "Outstanding customer dues", expected: "dues_summary" },
    { category: "Customer Dues", q: "baki koto", expected: "dues_summary" },
    { category: "Customer Dues", q: "mot baki koto ache", expected: "dues_summary" },
    { category: "Customer Dues", q: "bakeya hisab", expected: "dues_summary" },
    { category: "Customer Dues", q: "pawna taka koto", expected: "dues_summary" },
    { category: "Customer Dues", q: "paona list dekhao", expected: "dues_summary" },
    { category: "Customer Dues", q: "Who owes us money?", expected: "dues_summary" },
    { category: "Customer Dues", q: "customers who owe money", expected: "dues_summary" },
    { category: "Customer Dues", q: "unpaid customers list", expected: "dues_summary" },
    { category: "Customer Dues", q: "total receivables", expected: "dues_summary" },
    { category: "Customer Dues", q: "customer debt summary", expected: "dues_summary" },
    { category: "Customer Dues", q: "how much due balance is open", expected: "dues_summary" },
    { category: "Customer Dues", q: "show due list", expected: "dues_summary" },
    { category: "Customer Dues", q: "baki list", expected: "dues_summary" },
    { category: "Customer Dues", q: "Biggest due customer", expected: "dues_summary" },
    { category: "Customer Dues", q: "Who owes the most?", expected: "dues_summary" },
    { category: "Customer Dues", q: "largest due balance", expected: "dues_summary" },
    { category: "Customer Dues", q: "highest due account", expected: "dues_summary" },
    { category: "Customer Dues", q: "top debtor", expected: "dues_summary" },
    { category: "Customer Dues", q: "shobcheye beshi baki kar", expected: "dues_summary" },
    { category: "Customer Dues", q: "max due right now", expected: "dues_summary" },
    { category: "Customer Dues", q: "pnding dues", expected: "dues_summary" }, // typo
    { category: "Customer Dues", q: "outstnding dues", expected: "dues_summary" }, // typo
    { category: "Customer Dues", q: "receivbles total", expected: "dues_summary" }, // typo

    // =========================================================================
    // 6. Sales, Memos, Average Ticket & Vehicle/Customer Lookups (25)
    // =========================================================================
    { category: "Sales & Lookups", q: "Today's sales", expected: "sales_today" },
    { category: "Sales & Lookups", q: "How much sales today?", expected: "sales_today" },
    { category: "Sales & Lookups", q: "ajker bikri koto", expected: "sales_today" },
    { category: "Sales & Lookups", q: "counter revenue today", expected: "sales_today" },
    { category: "Sales & Lookups", q: "today's memos", expected: "sales_today" },
    { category: "Sales & Lookups", q: "how many memos today", expected: "sales_today" },
    { category: "Sales & Lookups", q: "Yesterday's sales", expected: "sales_range" },
    { category: "Sales & Lookups", q: "last 7 days sales", expected: "sales_range" },
    { category: "Sales & Lookups", q: "this month sales", expected: "sales_range" },
    { category: "Sales & Lookups", q: "last month revenue", expected: "sales_range" },
    { category: "Sales & Lookups", q: "November 2026 sales", expected: "sales_range" },
    { category: "Sales & Lookups", q: "Recent memos", expected: "recent_memos" },
    { category: "Sales & Lookups", q: "latest receipts", expected: "recent_memos" },
    { category: "Sales & Lookups", q: "last invoices", expected: "recent_memos" },
    { category: "Sales & Lookups", q: "rcent memos", expected: "recent_memos" }, // typo
    { category: "Sales & Lookups", q: "Average memo value", expected: "avg_memo" },
    { category: "Sales & Lookups", q: "avg ticket size this month", expected: "avg_memo" },
    { category: "Sales & Lookups", q: "average bill last month", expected: "avg_memo" },
    { category: "Sales & Lookups", q: "Memo #1430", expected: "memo_lookup" },
    { category: "Sales & Lookups", q: `receipt ${memoId}`, expected: "memo_lookup" },
    { category: "Sales & Lookups", q: `invoice #${memoId}`, expected: "memo_lookup" },
    { category: "Sales & Lookups", q: "01712345678", expected: "mobile_lookup" },
    { category: "Sales & Lookups", q: "check customer 01712345678", expected: "mobile_lookup" },
    { category: "Sales & Lookups", q: "Chatto-Metro-Ga 12-9999", expected: "registration_lookup" },
    { category: "Sales & Lookups", q: "X Corolla sales", expected: "vehicle_sales" },

    // =========================================================================
    // 7. Shop Expenses (khoroch, range, biggest, keyword search) (25)
    // =========================================================================
    { category: "Expenses", q: "Today's expenses", expected: "expenses_today" },
    { category: "Expenses", q: "ajker khoroch koto", expected: "expenses_today" },
    { category: "Expenses", q: "How much did we spend today?", expected: "expenses_today" },
    { category: "Expenses", q: "daily overhead", expected: "expenses_today" },
    { category: "Expenses", q: "today's shop costs", expected: "expenses_today" },
    { category: "Expenses", q: "todays expence", expected: "expenses_today" }, // typo
    { category: "Expenses", q: "ajker kharach", expected: "expenses_today" },
    { category: "Expenses", q: "Yesterday's expenses", expected: "expenses_range" },
    { category: "Expenses", q: "gotokal er khoroch", expected: "expenses_range" },
    { category: "Expenses", q: "Last 7 days expenses", expected: "expenses_range" },
    { category: "Expenses", q: "this week spending", expected: "expenses_range" },
    { category: "Expenses", q: "This month expenses", expected: "expenses_range" },
    { category: "Expenses", q: "ei mash khoroch koto", expected: "expenses_range" },
    { category: "Expenses", q: "Last month expenses", expected: "expenses_range" },
    { category: "Expenses", q: "November expenses", expected: "expenses_range" },
    { category: "Expenses", q: "Biggest expenses this month", expected: "top_expenses" },
    { category: "Expenses", q: "largest expenses last month", expected: "top_expenses" },
    { category: "Expenses", q: "top expenses", expected: "top_expenses" },
    { category: "Expenses", q: "beshi khoroch ki te hoise", expected: "top_expenses" },
    { category: "Expenses", q: "Tea expense", expected: "expenses_search" },
    { category: "Expenses", q: "Petrol khoroch", expected: "expenses_search" },
    { category: "Expenses", q: "Shop rent cost", expected: "expenses_search" },
    { category: "Expenses", q: "Shampoo expenses", expected: "expenses_search" },
    { category: "Expenses", q: "Repair cost history", expected: "expenses_search" },
    { category: "Expenses", q: "Tools expense", expected: "expenses_search" },

    // =========================================================================
    // 8. Staff Payroll (15th-14th Cycle) & Staff Directory (25)
    // =========================================================================
    { category: "Payroll & Staff", q: "Salary status", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "payroll overview", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "15th to 14th payroll", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "beton status", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "payrol status", expected: "salary_overview" }, // typo
    { category: "Payroll & Staff", q: "Who hasn't been paid?", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "unpaid staff", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "kar beton baki ache", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "remaining salary this cycle", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "pending payroll", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "who got paid salary", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "settled staff this period", expected: "salary_overview" },
    { category: "Payroll & Staff", q: "Recent salary payments", expected: "salary_recent" },
    { category: "Payroll & Staff", q: "salary history", expected: "salary_recent" },
    { category: "Payroll & Staff", q: "latest salary log", expected: "salary_recent" },
    { category: "Payroll & Staff", q: "Sumon Sarkar salary", expected: "staff_salary_lookup" },
    { category: "Payroll & Staff", q: "Fahim Chowdhury beton", expected: "staff_salary_lookup" },
    { category: "Payroll & Staff", q: "Sakib Uddin payroll", expected: "staff_salary_lookup" },
    { category: "Payroll & Staff", q: "Rubel Rahman sallary", expected: "staff_salary_lookup" }, // typo
    { category: "Payroll & Staff", q: "Show staff list", expected: "staff_list" },
    { category: "Payroll & Staff", q: "How many staff do we have?", expected: "staff_list" },
    { category: "Payroll & Staff", q: "mechanics roster", expected: "staff_list" },
    { category: "Payroll & Staff", q: "Sumon Sarkar staff profile", expected: "staff_profile" },
    { category: "Payroll & Staff", q: "Show archived staff", expected: "archived_list" },
    { category: "Payroll & Staff", q: "inactive services list", expected: "archived_list" },

    // =========================================================================
    // 9. Parts Inventory, Valuation & Stock Health (25)
    // =========================================================================
    { category: "Parts & Stock", q: "Zero-stock parts", expected: "zero_stock" },
    { category: "Parts & Stock", q: "out of stock items", expected: "zero_stock" },
    { category: "Parts & Stock", q: "stock sesh kon gulo", expected: "zero_stock" },
    { category: "Parts & Stock", q: "stock nai kon parts", expected: "zero_stock" },
    { category: "Parts & Stock", q: "sold out parts", expected: "zero_stock" },
    { category: "Parts & Stock", q: "0 qty items", expected: "zero_stock" },
    { category: "Parts & Stock", q: "empty stock alert", expected: "zero_stock" },
    { category: "Parts & Stock", q: "Low stock parts", expected: "zero_stock" },
    { category: "Parts & Stock", q: "running low on parts", expected: "zero_stock" },
    { category: "Parts & Stock", q: "kom stock items", expected: "zero_stock" },
    { category: "Parts & Stock", q: "parts that need restock", expected: "zero_stock" },
    { category: "Parts & Stock", q: "Total stock value", expected: "stock_valuation" },
    { category: "Parts & Stock", q: "inventory worth", expected: "stock_valuation" },
    { category: "Parts & Stock", q: "maler dam koto total", expected: "stock_valuation" },
    { category: "Parts & Stock", q: "stock valuation", expected: "stock_valuation" },
    { category: "Parts & Stock", q: "inventory sale value", expected: "stock_valuation" },
    { category: "Parts & Stock", q: "legacy stock rows", expected: "orphan_stock" },
    { category: "Parts & Stock", q: "orphan stock count", expected: "orphan_stock" },
    { category: "Parts & Stock", q: "Oil Filter stock", expected: "item_lookup" },
    { category: "Parts & Stock", q: "how many Brake Pad left", expected: "item_lookup" },
    { category: "Parts & Stock", q: "Spark Plug price", expected: "item_lookup" },
    { category: "Parts & Stock", q: "Oil Flter stock", expected: "item_lookup" }, // typo
    { category: "Parts & Stock", q: "Show parts catalog", expected: "stock_summary" },
    { category: "Parts & Stock", q: "inventory summary", expected: "stock_summary" },
    { category: "Parts & Stock", q: "invntory list", expected: "stock_summary" }, // typo

    // =========================================================================
    // 10. Services, Pricing, Job Cards, Cars & Universal Search (25)
    // =========================================================================
    { category: "Services & Ops", q: "Top services this month", expected: "sales_by_service" },
    { category: "Services & Ops", q: "best selling services last month", expected: "sales_by_service" },
    { category: "Services & Ops", q: "popular services", expected: "sales_by_service" },
    { category: "Services & Ops", q: "service revenue breakdown", expected: "sales_by_service" },
    { category: "Services & Ops", q: "highest earning services", expected: "sales_by_service" },
    { category: "Services & Ops", q: "Show services & prices", expected: "services_list" },
    { category: "Services & Ops", q: "service rate card", expected: "services_list" },
    { category: "Services & Ops", q: "service menu", expected: "services_list" },
    { category: "Services & Ops", q: "How many services do we offer?", expected: "services_list" },
    { category: "Services & Ops", q: "wash price", expected: "services_list" },
    { category: "Services & Ops", q: "Full Wash rate", expected: "services_list" },
    { category: "Services & Ops", q: "polish charge", expected: "services_list" },
    { category: "Services & Ops", q: "Engine Oil Change fee", expected: "services_list" },
    { category: "Services & Ops", q: "most expensive service", expected: "services_list" },
    { category: "Services & Ops", q: "cheapest service", expected: "services_list" },
    { category: "Services & Ops", q: "servce rates", expected: "services_list" }, // typo
    { category: "Services & Ops", q: "Latest job cards", expected: "jobcards_list" },
    { category: "Services & Ops", q: "list all work orders", expected: "jobcards_list" },
    { category: "Services & Ops", q: "workshop orders", expected: "jobcards_list" },
    { category: "Services & Ops", q: `Job card #${orderId}`, expected: "jobcard_lookup" },
    { category: "Services & Ops", q: `work order ${orderId}`, expected: "jobcard_lookup" },
    { category: "Services & Ops", q: "Show saved cars", expected: "cars_list" },
    { category: "Services & Ops", q: "vehicle directory", expected: "cars_list" },
    { category: "Services & Ops", q: "Wagon R", expected: "universal_search" },
    { category: "Services & Ops", q: "Check Fahim Chowdhury phone", expected: "universal_search" },

    // =========================================================================
    // 11. Operational How-To Workflows (English + Banglish + Paraphrases) (25)
    // =========================================================================
    { category: "How-To Workflows", q: "How to create a sale memo", expected: "guide_sale_memo" },
    { category: "How-To Workflows", q: "kivabe sale memo banabo", expected: "guide_sale_memo" },
    { category: "How-To Workflows", q: "steps to record a new sale", expected: "guide_sale_memo" },
    { category: "How-To Workflows", q: "How to collect dues", expected: "guide_dues" },
    { category: "How-To Workflows", q: "kemne baki collect korbo", expected: "guide_dues" },
    { category: "How-To Workflows", q: "how to receive partial payment", expected: "guide_dues" },
    { category: "How-To Workflows", q: "How to create a Job Card", expected: "guide_jobcard" },
    { category: "How-To Workflows", q: "kivabe job card banabo", expected: "guide_jobcard" },
    { category: "How-To Workflows", q: "How to create an Estimate", expected: "guide_estimate" },
    { category: "How-To Workflows", q: "make a quotation", expected: "guide_estimate" },
    { category: "How-To Workflows", q: "proforma quote", expected: "guide_estimate" },
    { category: "How-To Workflows", q: "How does the 15th to 14th payroll cycle work?", expected: "guide_salary" },
    { category: "How-To Workflows", q: "how to pay staff salary advance", expected: "guide_salary" },
    { category: "How-To Workflows", q: "How to buy and sell stock", expected: "guide_stock" },
    { category: "How-To Workflows", q: "kivabe stock add korbo", expected: "guide_stock" },
    { category: "How-To Workflows", q: "negative stock protection", expected: "guide_negative_stock" },
    { category: "How-To Workflows", q: "How to record shop expenses", expected: "guide_expense" },
    { category: "How-To Workflows", q: "kivabe khoroch add korbo", expected: "guide_expense" },
    { category: "How-To Workflows", q: "How to delete a sale memo", expected: "guide_edit_delete_sale" },
    { category: "How-To Workflows", q: "how to edit an expense", expected: "guide_edit_delete_expense" },
    { category: "How-To Workflows", q: "how to edit a salary without double counting", expected: "guide_edit_salary" },
    { category: "How-To Workflows", q: "Can I delete a staff member?", expected: "guide_archive" },
    { category: "How-To Workflows", q: "How to add a new staff member", expected: "guide_setup_catalog" },
    { category: "How-To Workflows", q: "How do discounts work?", expected: "guide_discount" },
    { category: "How-To Workflows", q: "Why does mobile start with 01?", expected: "guide_returning_customer" },

    // =========================================================================
    // 12. System Features, Print, Shortcuts, Security, Cloud & Shop Info (25)
    // =========================================================================
    { category: "System & Info", q: "How to add a custom car color", expected: "guide_car_colors" },
    { category: "System & Info", q: "How to print A4", expected: "guide_print" },
    { category: "System & Info", q: "save report as pdf", expected: "guide_print" },
    { category: "System & Info", q: "letterhead printing", expected: "guide_print" },
    { category: "System & Info", q: "Keyboard shortcuts", expected: "guide_shortcuts" },
    { category: "System & Info", q: "hotkeys for fast counter entry", expected: "guide_shortcuts" },
    { category: "System & Info", q: "shorcuts list", expected: "guide_shortcuts" }, // typo
    { category: "System & Info", q: "How to use Ctrl+K global search", expected: "guide_global_search" },
    { category: "System & Info", q: "Dark mode", expected: "guide_theme" },
    { category: "System & Info", q: "switch to night shift theme", expected: "guide_theme" },
    { category: "System & Info", q: "Forgot password", expected: "guide_forgot_password" },
    { category: "System & Info", q: "How to change password", expected: "guide_change_password" },
    { category: "System & Info", q: "sign out other browsers", expected: "guide_change_password" },
    { category: "System & Info", q: "Does it work offline without internet?", expected: "guide_offline_cloud" },
    { category: "System & Info", q: "Will Turso keep 1 year data on free tier?", expected: "guide_offline_cloud" },
    { category: "System & Info", q: "How to backup database", expected: "guide_offline_cloud" },
    { category: "System & Info", q: "What reports are available?", expected: "guide_reports_overview" },
    { category: "System & Info", q: "Date range presets and 14-day memory", expected: "guide_date_presets" },
    { category: "System & Info", q: "Can I use this on my mobile phone?", expected: "guide_mobile_usage" },
    { category: "System & Info", q: "Do old Django URLs still work?", expected: "guide_legacy_django" },
    { category: "System & Info", q: "How is profit calculated?", expected: "guide_profit_formula" },
    { category: "System & Info", q: "Where is Kings Auto Complex located?", expected: "guide_shop_info" },
    { category: "System & Info", q: "Are you AI or offline chatbot?", expected: "guide_help" },
    { category: "System & Info", q: "Assalamu alaikum", expected: "greeting" },
    { category: "System & Info", q: "Dhonnobad", expected: "thanks" },
  ];
}

describe("workshop assistant 300-question paraphrase, synonym, typo & Banglish benchmark", () => {
  it("contains exactly 300 unique relatable workshop questions", () => {
    const cases = build300Questions(seededMemoId, seededOrderId);
    expect(cases).toHaveLength(300);
    const unique = new Set(cases.map((c) => c.q.trim().toLowerCase()));
    expect(unique.size).toBe(300);
  });

  const CATEGORIES = [
    "Today Summary",
    "Period Profit",
    "Comparisons & Trends",
    "Payments",
    "Customer Dues",
    "Sales & Lookups",
    "Expenses",
    "Payroll & Staff",
    "Parts & Stock",
    "Services & Ops",
    "How-To Workflows",
    "System & Info",
  ];

  for (const cat of CATEGORIES) {
    it(
      `answers all 25 "${cat}" questions accurately (with paraphrases, synonyms, typos & Banglish)`,
      async () => {
        const cases = build300Questions(seededMemoId, seededOrderId).filter((c) => c.category === cat);
        expect(cases).toHaveLength(25);

        const failures: string[] = [];
        for (const c of cases) {
          const reply = await answerWorkshopQuestion(db, c.q, TODAY);
          const allowed = Array.isArray(c.expected) ? c.expected : [c.expected];
          if (!allowed.includes(reply.intent)) {
            failures.push(`"${c.q}" -> got "${reply.intent}" (expected ${allowed.join("|")})`);
          }
          if (!reply.title || !reply.message) {
            failures.push(`"${c.q}" -> empty title or message`);
          }
        }
        expect(failures).toEqual([]);
      },
      30_000
    );
  }
});
