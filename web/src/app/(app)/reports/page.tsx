import React from "react";
import Link from "next/link";
import { ArrowRight, FileSpreadsheet, Receipt, Wallet, Wrench } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Reports Hub" };

const REPORT_SECTIONS = [
  {
    heading: "Financial Statements",
    description: "Auditable daily and multi-month profit reconciliation with A4 letterhead printouts.",
    icon: <FileSpreadsheet className="h-4.5 w-4.5" />,
    links: [
      { label: "Cash Sale / Monthly Statement", href: "/reports/monthly", detail: "Daily sales, dues, costs, salaries & profit" },
      { label: "Month-to-Month Profit Statement", href: "/reports/month-to-month", detail: "12 editable bi-monthly periods + grand profit" },
      { label: "Removed Data", href: "/reports/removed", detail: "Audit log of removed car entries with reason, date, time & vehicle info" },
    ],
  },
  {
    heading: "Sales Reports",
    description: "Every counter memo grouped by day, custom range, service line, or full search.",
    icon: <Receipt className="h-4.5 w-4.5" />,
    links: [
      { label: "Daily Sale (Today)", href: "/sales?tab=today", detail: "Today's memos grouped by Memo #" },
      { label: "Monthly Sale (By Service)", href: "/sales?tab=by-service", detail: "Revenue totals grouped by service category" },
      { label: "Staff-Wise Report", href: "/reports/staff", detail: "Date, cars, services & Taka with single-staff daily breakdown" },
      { label: "Previous / Date Range Sale", href: "/sales?tab=range", detail: "Printable date-range ledger with grand total" },
      { label: "All Sales (Search)", href: "/sales?tab=all", detail: "Filter by mobile number and car registration" },
      { label: "Customer Dues", href: "/dues", detail: "Outstanding & pending receivables" },
    ],
  },
  {
    heading: "Expenses & Payroll",
    description: "Daily shop overhead, staff salary disbursements, and 15th-to-14th payroll balances.",
    icon: <Wallet className="h-4.5 w-4.5" />,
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
    icon: <Wrench className="h-4.5 w-4.5" />,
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5">
          {REPORT_SECTIONS.filter((_, idx) => idx % 2 === 0).map((sec) => (
            <ReportSectionCard key={sec.heading} sec={sec} />
          ))}
        </div>
        <div className="space-y-5">
          {REPORT_SECTIONS.filter((_, idx) => idx % 2 === 1).map((sec) => (
            <ReportSectionCard key={sec.heading} sec={sec} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ReportSectionCard({ sec }: { sec: (typeof REPORT_SECTIONS)[number] }) {
  return (
    <section className="kac-sheet overflow-hidden">
      <div
        className="px-5 py-4 border-b flex items-start gap-3"
        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
      >
        <span className="kac-icon-plate" aria-hidden="true">
          {sec.icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold tracking-[-0.01em]">{sec.heading}</h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
            {sec.description}
          </p>
        </div>
      </div>
      <ul className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
        {sec.links.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="group flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[var(--bg-hover)] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold">{item.label}</div>
                <div className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                  {item.detail}
                </div>
              </div>
              <ArrowRight
                className="h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
                style={{ color: "var(--fg-muted)" }}
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
