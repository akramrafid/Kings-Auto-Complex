import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requirePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Reports Hub" };

const REPORT_SECTIONS = [
  {
    heading: "Financial Statements",
    description: "Auditable daily and multi-month profit reconciliation with A4 letterhead printouts.",
    links: [
      { label: "Cash Sale / Monthly Statement", href: "/reports/monthly", detail: "Daily sales, dues, costs, salaries & profit" },
      { label: "Month-to-Month Profit Statement", href: "/reports/month-to-month", detail: "12 editable bi-monthly periods + grand profit" },
    ],
  },
  {
    heading: "Sales Reports",
    description: "Every counter memo grouped by day, custom range, service line, or full search.",
    links: [
      { label: "Daily Sale (Today)", href: "/sales?tab=today", detail: "Today's memos grouped by Memo #" },
      { label: "Monthly Sale (By Service)", href: "/sales?tab=by-service", detail: "Revenue totals grouped by service category" },
      { label: "Previous / Date Range Sale", href: "/sales?tab=range", detail: "Printable date-range ledger with grand total" },
      { label: "All Sales (Search)", href: "/sales?tab=all", detail: "Filter by mobile number and car registration" },
      { label: "Customer Dues", href: "/dues", detail: "Outstanding & pending receivables" },
    ],
  },
  {
    heading: "Expenses & Payroll",
    description: "Daily shop overhead, staff salary disbursements, and 15th-to-14th payroll balances.",
    links: [
      { label: "Daily Costs (Today)", href: "/expenses?tab=today", detail: "Today's expenses and total" },
      { label: "Monthly / Date Range Costs", href: "/expenses?tab=range", detail: "Printable expense ledger by range" },
      { label: "All Costs", href: "/expenses?tab=all", detail: "Search complete expense history" },
      { label: "Staff Salary Overview", href: "/salary/staff", detail: "Per-staff 15th–14th period reports" },
      { label: "All Salary Payments", href: "/salary", detail: "Searchable disbursement ledger" },
    ],
  },
  {
    heading: "Workshop Registers & Catalogs",
    description: "Operational directories and inventory records.",
    links: [
      { label: "Job Cards", href: "/job-cards", detail: "Saved customer intake & diagnosis orders" },
      { label: "Stock Register", href: "/stock", detail: "Live parts quantities and adjustments" },
      { label: "Parts / Items", href: "/items", detail: "Unit cost and sale pricing" },
      { label: "Services", href: "/services", detail: "Workshop services & standard charges" },
      { label: "Staff Directory", href: "/staff", detail: "Technicians, NID, salaries & status" },
      { label: "Cars Directory", href: "/cars", detail: "Saved vehicle models & colors" },
    ],
  },
];

export default async function ReportsHubPage() {
  await requirePageSession();

  return (
    <div>
      <PageHeader
        title="Reports Hub"
        subtitle="Direct access to every ledger, register, payroll statement, and printable financial summary."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {REPORT_SECTIONS.map((sec) => (
          <section key={sec.heading} className="kac-sheet overflow-hidden">
            <div
              className="px-5 py-3.5 border-b"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-sm font-bold">{sec.heading}</h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                {sec.description}
              </p>
            </div>
            <ul className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
              {sec.links.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{item.label}</div>
                      <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                        {item.detail}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0" style={{ color: "var(--fg-muted)" }} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
