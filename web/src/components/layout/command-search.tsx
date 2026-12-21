"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  X,
  Receipt,
  ClipboardList,
  FileText,
  HandCoins,
  Banknote,
  ArrowLeftRight,
  Users,
  Wrench,
  Package,
  ArrowRight,
  FileSpreadsheet,
  Wallet,
} from "@/components/ui/icons";
import type { GlobalSearchResult } from "@/server/reports";
import { formatTaka } from "@/lib/money";
import { formatDateDisplay } from "@/lib/dates";

const QUICK_ROUTES = [
  { label: "New Sale Memo", href: "/sales/new", hint: "Counter POS", icon: <Receipt className="h-4 w-4" /> },
  { label: "New Job Card", href: "/job-cards/new", hint: "Workshop", icon: <ClipboardList className="h-4 w-4" /> },
  { label: "New Estimate / Quotation", href: "/estimates/new", hint: "A4 Print", icon: <FileText className="h-4 w-4" /> },
  { label: "Add Expenses", href: "/expenses/new", hint: "Money", icon: <Wallet className="h-4 w-4" /> },
  { label: "Collect Customer Dues", href: "/dues", hint: "Money", icon: <HandCoins className="h-4 w-4" /> },
  { label: "Pay Staff Salary", href: "/salary/pay", hint: "Payroll", icon: <Banknote className="h-4 w-4" /> },
  { label: "Stock Buy / Sell", href: "/stock/move", hint: "Inventory", icon: <ArrowLeftRight className="h-4 w-4" /> },
  { label: "Monthly Profit Statement", href: "/reports/monthly", hint: "Reports", icon: <FileSpreadsheet className="h-4 w-4" /> },
];

export function CommandSearch() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fetchedFor, setFetchedFor] = useState("");
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const trimmedQuery = query.trim();
  const loading = Boolean(trimmedQuery) && fetchedFor !== trimmedQuery;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!trimmedQuery) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmedQuery)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as GlobalSearchResult;
          setResults(data);
          setFetchedFor(trimmedQuery);
        }
      } catch {
        // aborted
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery]);

  const navigate = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  const hasMatches =
    results &&
    (results.memos.length > 0 ||
      results.jobcards.length > 0 ||
      results.staff.length > 0 ||
      results.services.length > 0 ||
      results.items.length > 0);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2.5 rounded-[9px] border px-3 h-9 text-sm transition-[border-color] cursor-pointer min-w-0 flex-1 max-w-sm hover:border-[var(--fg-muted)]"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderColor: "var(--border-subtle)",
          color: "var(--fg-muted)",
        }}
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate text-left flex-1 text-[13px]">Search memos, reg, staff...</span>
        <kbd
          className="hidden sm:inline-block rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold"
          style={{
            borderColor: "var(--border-strong)",
            backgroundColor: "var(--bg-surface)",
            color: "var(--fg-secondary)",
          }}
        >
          Ctrl K
        </kbd>
      </button>

      <dialog
        ref={dialogRef}
        className="kac-dialog"
        style={{ maxWidth: "38rem" }}
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) setOpen(false);
        }}
        aria-label="Global workshop search"
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--focus-ring)]"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
          <label htmlFor="kac-command-search" className="sr-only">
            Search memos, mobile, registration, job cards, staff, services, or parts
          </label>
          <input
            ref={inputRef}
            id="kac-command-search"
            type="search"
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              if (!val.trim()) {
                setResults(null);
                setFetchedFor("");
              }
            }}
            placeholder="Search memo #, mobile, car registration, job card, staff, service, part..."
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: "var(--fg-primary)" }}
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close search"
            className="kac-btn-ghost p-1 rounded cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
          {!query.trim() ? (
            <div>
              <div
                className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider"
                style={{ color: "var(--fg-muted)" }}
              >
                Quick Jump
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {QUICK_ROUTES.map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => navigate(item.href)}
                    className="flex items-center justify-between gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left text-sm transition-colors cursor-pointer hover:bg-[var(--bg-subtle)] hover:border-[var(--border-subtle)]"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="kac-icon-plate kac-icon-plate-sm" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span className="font-medium truncate">{item.label}</span>
                    </span>
                    <span className="text-[11px] font-medium shrink-0" style={{ color: "var(--fg-muted)" }}>
                      {item.hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : loading ? (
            <p className="py-6 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
              Searching workshop records...
            </p>
          ) : !hasMatches ? (
            <p className="py-6 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
              No records found matching &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <>
              {results.memos.length > 0 ? (
                <ResultGroup title="Sale Memos" icon={<Receipt className="h-3.5 w-3.5" />}>
                  {results.memos.map((m) => (
                    <button
                      key={m.memoId}
                      type="button"
                      onClick={() =>
                        navigate(
                          `/sales?tab=all&mobile=${encodeURIComponent(m.customerMobile || "")}&registration=${encodeURIComponent(m.carReg || "")}`
                        )
                      }
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold">Memo #{m.memoId}</span>
                        <span className="mx-1.5 opacity-40">·</span>
                        <span>{m.carName || "Vehicle"}</span>
                        {m.carReg ? (
                          <span className="ml-1.5 font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                            ({m.carReg})
                          </span>
                        ) : null}
                        <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                          {formatDateDisplay(m.saleDate)} · {m.customerMobile || "—"}
                        </div>
                      </div>
                      <span className="num font-semibold shrink-0">{formatTaka(m.totalPaid)}</span>
                    </button>
                  ))}
                </ResultGroup>
              ) : null}

              {results.jobcards.length > 0 ? (
                <ResultGroup title="Job Cards" icon={<ClipboardList className="h-3.5 w-3.5" />}>
                  {results.jobcards.map((j) => (
                    <button
                      key={j.orderId}
                      type="button"
                      onClick={() => navigate(`/job-cards/${j.orderId}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-semibold">Order #{j.orderId}</span>
                        <span className="mx-1.5 opacity-40">·</span>
                        <span>{j.customerName || "Unnamed Customer"}</span>
                        <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                          {j.vehicle} {j.reg ? `(${j.reg})` : ""} · {j.orderDate}
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5" style={{ color: "var(--fg-muted)" }} />
                    </button>
                  ))}
                </ResultGroup>
              ) : null}

              {results.staff.length > 0 ? (
                <ResultGroup title="Staff" icon={<Users className="h-3.5 w-3.5" />}>
                  {results.staff.map((s) => (
                    <button
                      key={s.staffId}
                      type="button"
                      onClick={() => navigate(`/salary/staff/${s.staffId}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <span>{s.staffName}</span>
                      <span className="text-xs font-mono" style={{ color: "var(--fg-muted)" }}>
                        {s.mobile || "Salary Report"}
                      </span>
                    </button>
                  ))}
                </ResultGroup>
              ) : null}

              {results.services.length > 0 ? (
                <ResultGroup title="Services" icon={<Wrench className="h-3.5 w-3.5" />}>
                  {results.services.map((s) => (
                    <button
                      key={s.serviceId}
                      type="button"
                      onClick={() => navigate(`/services/${s.serviceId}/edit`)}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <span>{s.serviceName}</span>
                      <span className="num text-xs font-semibold">{formatTaka(s.serviceCharge)}</span>
                    </button>
                  ))}
                </ResultGroup>
              ) : null}

              {results.items.length > 0 ? (
                <ResultGroup title="Parts & Stock" icon={<Package className="h-3.5 w-3.5" />}>
                  {results.items.map((i) => (
                    <button
                      key={i.itemId}
                      type="button"
                      onClick={() => navigate(`/stock?search=${encodeURIComponent(i.itemName)}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <span>{i.itemName}</span>
                      <span className="num text-xs font-semibold">Qty: {i.stockQty}</span>
                    </button>
                  ))}
                </ResultGroup>
              ) : null}
            </>
          )}
        </div>

        <div
          className="flex items-center justify-between px-4 py-2 border-t text-[11px]"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
            color: "var(--fg-muted)",
          }}
        >
          <span className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <FileSpreadsheet className="h-3 w-3" /> Memos & Job Cards
            </span>
            <span className="inline-flex items-center gap-1">
              <Wallet className="h-3 w-3" /> Staff & Services
            </span>
          </span>
          <span>ESC to close</span>
        </div>
      </dialog>
    </>
  );
}

function ResultGroup({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-bold uppercase tracking-wider"
        style={{ color: "var(--fg-muted)" }}
      >
        {icon}
        {title}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}
