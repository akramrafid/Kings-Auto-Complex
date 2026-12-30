"use client";

import React, { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Receipt,
  ListOrdered,
  ClipboardList,
  FileText,
  HandCoins,
  Wallet,
  Banknote,
  Boxes,
  Package,
  Wrench,
  Users,
  Car,
  BarChart3,
  CalendarRange,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  X,
  Plus,
  Sun,
  Moon,
  Trash2,
  Eye,
  UserCheck,
} from "@/components/ui/icons";
import { logoutAction } from "@/app/actions/auth";
import { SHOP_INFO } from "@/lib/constants";
import {
  getCounterSheetSnapshot,
  getServerCounterSheetSnapshot,
  subscribeCounterSheet,
} from "@/lib/counter-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CommandSearch } from "@/components/layout/command-search";
import { ReadOnlyProvider } from "@/components/layout/read-only-context";
import { WorkshopAssistant } from "@/components/layout/workshop-assistant";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  matchPrefix?: string;
  exact?: boolean;
  writeOnly?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", href: "/", icon: <LayoutDashboard className="h-4 w-4" />, exact: true },
    ],
  },
  {
    title: "Counter",
    items: [
      { label: "New Sale Memo", href: "/sales/new", icon: <Receipt className="h-4 w-4" />, exact: true, writeOnly: true },
      { label: "Sales Ledger", href: "/sales", icon: <ListOrdered className="h-4 w-4" />, exact: true },
      { label: "Dues", href: "/dues", icon: <HandCoins className="h-4 w-4" />, matchPrefix: "/dues" },
      { label: "Job Cards", href: "/job-cards", icon: <ClipboardList className="h-4 w-4" />, matchPrefix: "/job-cards" },
      { label: "Estimate / Quote", href: "/estimates/new", icon: <FileText className="h-4 w-4" />, matchPrefix: "/estimates", writeOnly: true },
    ],
  },
  {
    title: "Money",
    items: [
      { label: "Expenses", href: "/expenses", icon: <Wallet className="h-4 w-4" />, matchPrefix: "/expenses" },
      { label: "Salary & Payroll", href: "/salary", icon: <Banknote className="h-4 w-4" />, matchPrefix: "/salary" },
    ],
  },
  {
    title: "Inventory",
    items: [
      { label: "Stock Register", href: "/stock", icon: <Boxes className="h-4 w-4" />, matchPrefix: "/stock" },
      { label: "Parts & Items", href: "/items", icon: <Package className="h-4 w-4" />, matchPrefix: "/items" },
    ],
  },
  {
    title: "Setup",
    items: [
      { label: "Services", href: "/services", icon: <Wrench className="h-4 w-4" />, matchPrefix: "/services" },
      { label: "Staff", href: "/staff", icon: <Users className="h-4 w-4" />, matchPrefix: "/staff" },
      { label: "Cars", href: "/cars", icon: <Car className="h-4 w-4" />, matchPrefix: "/cars" },
    ],
  },
  {
    title: "Reports",
    items: [
      { label: "Reports Hub", href: "/reports", icon: <BarChart3 className="h-4 w-4" />, exact: true },
      {
        label: "Monthly Statement",
        href: "/reports/monthly",
        icon: <FileSpreadsheet className="h-4 w-4" />,
        matchPrefix: "/reports/monthly",
      },
      {
        label: "Month-to-Month",
        href: "/reports/month-to-month",
        icon: <CalendarRange className="h-4 w-4" />,
        matchPrefix: "/reports/month-to-month",
      },
      {
        label: "Staff-Wise Report",
        href: "/reports/staff",
        icon: <UserCheck className="h-4 w-4" />,
        matchPrefix: "/reports/staff",
      },
      {
        label: "Removed Data",
        href: "/reports/removed",
        icon: <Trash2 className="h-4 w-4" />,
        matchPrefix: "/reports/removed",
      },
    ],
  },
];

const REFRESH_MS = 60_000;
/** Pages someone may be typing in; the open sale and expense sheets keep themselves in step. */
const FORM_PATH = /\/(new|edit|pay|move)(\/|$)|^\/account/;

export function AppShell({
  user,
  children,
}: {
  user: { username: string; displayName: string; readOnly?: boolean };
  children: React.ReactNode;
}) {
  const readOnly = Boolean(user.readOnly);
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeOverride, setThemeOverride] = useState<"light" | "dark" | null>(null);
  const [logoutBlockMessage, setLogoutBlockMessage] = useState<string | null>(null);
  const [signingOut, startSignOut] = useTransition();

  useEffect(() => {
    if (FORM_PATH.test(pathname)) return;
    let last = Date.now();
    const refresh = (minAge: number) => {
      if (document.visibilityState !== "visible" || Date.now() - last < minAge) return;
      last = Date.now();
      router.refresh();
    };
    const onFocus = () => refresh(REFRESH_MS / 4);
    const timer = window.setInterval(() => refresh(REFRESH_MS), REFRESH_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [pathname, router]);

  const sheetStatus = useSyncExternalStore(
    subscribeCounterSheet,
    getCounterSheetSnapshot,
    getServerCounterSheetSnapshot
  );

  const buildCounterBlockMessage = (status: ReturnType<typeof getCounterSheetSnapshot>) => {
    const rowLabel = `${status.rowCount} unconfirmed row${status.rowCount === 1 ? "" : "s"}`;
    if (status.incompleteDueCount > 0) {
      return `Today's counter sheet still has ${rowLabel}, including ${status.incompleteDueCount} Due row${status.incompleteDueCount === 1 ? "" : "s"} missing an authorized Reference (Rafsun, Hamid, Ikti, or Karim) or Due bill photo. Complete every Due row and click Confirm & Save on New Sale Memo before signing out.`;
    }
    return `Today's counter sheet still has ${rowLabel} waiting to be closed. Open New Sale Memo and click Confirm & Save before signing out.`;
  };

  const handleLogoutClick = () => {
    if (!readOnly) {
      const latest = getCounterSheetSnapshot();
      if (latest.hasUnconfirmed) {
        setLogoutBlockMessage(buildCounterBlockMessage(latest));
        return;
      }
    }
    startSignOut(async () => {
      const res = await logoutAction();
      if (res && !res.ok) {
        setLogoutBlockMessage(res.error);
      }
    });
  };

  const domTheme = useSyncExternalStore<"light" | "dark">(
    () => () => {},
    () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"),
    () => "light"
  );
  const theme = themeOverride ?? domTheme;

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setThemeOverride(next);
    if (next === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    try {
      localStorage.setItem("kac-theme", next);
    } catch {
      // ignore storage failure
    }
  };

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    if (item.matchPrefix) return pathname === item.matchPrefix || pathname.startsWith(`${item.matchPrefix}/`);
    return pathname === item.href;
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="kac-rail flex h-full flex-col">
      {/* Brand header — transparent crest emblem */}
      <div
        className="flex items-center gap-2.5 px-3.5 py-3 border-b shrink-0"
        style={{
          borderColor: "var(--rail-border)",
          background:
            "radial-gradient(ellipse 85% 95% at 14% 0%, rgba(240, 190, 40, 0.12), transparent 72%)",
        }}
      >
        <Link
          href="/"
          prefetch={false}
          onClick={onNavigate}
          className="flex items-center gap-2.5 min-w-0 flex-1 group"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo-emblem.png"
            alt={SHOP_INFO.name}
            className="h-8 w-auto max-w-[52px] object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold tracking-[-0.015em] leading-tight truncate text-[#F7F6F2]">
              {SHOP_INFO.name}
            </div>
            <div className="text-[10.5px] leading-tight truncate mt-0.5 font-medium" style={{ color: "var(--gold-fill)" }}>
              {SHOP_INFO.banglaName}
            </div>
          </div>
        </Link>
        {onNavigate ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg hover:bg-white/10 cursor-pointer text-[#F4F3EF]"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Navigation groups — fits all 16 workshop links cleanly inside 768px counter viewport */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-2.5">
        {NAV_GROUPS.map((group) => {
          const visibleItems = readOnly
            ? group.items.filter((item) => !item.writeOnly)
            : group.items;
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title}>
              <div
                className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.13em]"
                style={{ color: "var(--rail-muted)" }}
              >
                {group.title}
              </div>
              <ul className="space-y-0.5">
                {visibleItems.map((item) => {
                  const active = isActive(item);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        prefetch={false}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        data-active={active ? "true" : undefined}
                        className="kac-rail-link"
                      >
                        <span className="shrink-0 opacity-95">{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Compact single-strip Account & Sign Out footer */}
      <div
        className="px-2.5 py-2.5 border-t flex items-center justify-between gap-1.5 shrink-0"
        style={{ borderColor: "var(--rail-border)", backgroundColor: "var(--rail-surface)" }}
      >
        <Link
          href="/account"
          prefetch={false}
          onClick={onNavigate}
          aria-current={pathname === "/account" ? "page" : undefined}
          data-active={pathname === "/account" ? "true" : undefined}
          className="kac-rail-link min-w-0 flex-1 py-1.5"
        >
          <KeyRound className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-semibold text-xs">@{user.username}</span>
        </Link>

        <button
          type="button"
          onClick={handleLogoutClick}
          disabled={signingOut}
          title={
            !readOnly && sheetStatus.hasUnconfirmed
              ? "Confirm & Save today's counter sheet before signing out"
              : "Sign out"
          }
          className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer hover:bg-white/10 hover:text-white disabled:opacity-60"
          style={
            !readOnly && sheetStatus.hasUnconfirmed
              ? {
                  color: "var(--gold-fill)",
                  backgroundColor: "rgba(240, 190, 40, 0.12)",
                  border: "1px solid rgba(240, 190, 40, 0.35)",
                }
              : { color: "var(--rail-muted)" }
          }
        >
          {!readOnly && sheetStatus.hasUnconfirmed ? (
            <Lock className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <LogOut className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <ReadOnlyProvider readOnly={readOnly}>
      <div className="min-h-screen flex items-stretch" data-readonly={readOnly ? "true" : undefined}>
      <a
        href="#main-content"
        className="no-print sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] kac-btn kac-btn-primary kac-btn-sm"
      >
        Skip to main content
      </a>
      {/* Desktop Obsidian Rail — full document height, inner menu sticky at viewport */}
      <aside
        className="no-print hidden lg:block w-60 shrink-0 border-r"
        style={{ backgroundColor: "var(--rail-bg)", borderColor: "var(--rail-border)" }}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onKeyDown={(e) => {
            if (e.key === "Escape") setMobileOpen(false);
          }}
          className="no-print fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            {renderSidebarContent(() => setMobileOpen(false))}
          </aside>
        </div>
      ) : null}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Frosted sticky utility command bar */}
        <header className="no-print kac-topbar sticky top-0 z-30 h-[60px] border-b flex items-center gap-2.5 px-4 xl:px-7">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="lg:hidden kac-cmd-iconbtn shrink-0"
          >
            <Menu className="h-4 w-4" />
          </button>

          <CommandSearch />

          <div className="ml-auto flex items-center gap-2.5 shrink-0">
            {readOnly ? (
              <span
                className="hidden sm:inline-flex items-center gap-1.5 rounded-[11px] border px-3 h-[38px] text-xs font-bold shrink-0"
                style={{
                  backgroundColor: "var(--gold-soft)",
                  borderColor: "var(--border-strong)",
                  color: "var(--gold-text)",
                }}
              >
                <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                View-Only
              </span>
            ) : (
              <div className="hidden md:flex items-center">
                <div className="kac-cmd-dock" role="group" aria-label="Quick workshop actions">
                  <Link href="/sales/new" prefetch={false} className="kac-cmd-primary">
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>New Sale</span>
                  </Link>
                  <span
                    className="h-4 w-px mx-0.5 shrink-0"
                    style={{ backgroundColor: "var(--border-strong)" }}
                    aria-hidden="true"
                  />
                  <Link
                    href="/job-cards/new"
                    prefetch={false}
                    data-active={pathname === "/job-cards/new" ? "true" : undefined}
                    className="kac-cmd-link"
                  >
                    <ClipboardList className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span>Job Card</span>
                  </Link>
                  <Link
                    href="/estimates/new"
                    prefetch={false}
                    data-active={pathname.startsWith("/estimates") ? "true" : undefined}
                    className="kac-cmd-link"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span>Estimate</span>
                  </Link>
                  <Link
                    href="/expenses/new"
                    prefetch={false}
                    data-active={pathname === "/expenses/new" ? "true" : undefined}
                    className="kac-cmd-link"
                  >
                    <Wallet className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span>Expense</span>
                  </Link>
                </div>
              </div>
            )}

            <span
              className="hidden md:block h-5 w-px shrink-0"
              style={{ backgroundColor: "var(--border-subtle)" }}
              aria-hidden="true"
            />

            <div className="flex items-center gap-2 shrink-0">
              <WorkshopAssistant />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light workspace" : "Switch to dark night-shift mode"}
                title={theme === "dark" ? "Light workspace" : "Dark night-shift mode"}
                className="kac-cmd-iconbtn"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </header>

        {readOnly ? (
          <div
            role="note"
            aria-label="Mobile view-only mode active"
            className="no-print border-b px-4 lg:px-7 py-2 flex items-center gap-2 text-xs font-medium"
            style={{
              backgroundColor: "var(--gold-soft)",
              borderColor: "var(--border-subtle)",
              color: "var(--gold-text)",
            }}
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              <strong>View-Only Mode (Mobile):</strong> You can inspect all sales, dues, stock &amp; reports here. Use the shop PC to add, edit, or delete records.
            </span>
          </div>
        ) : null}

        {/* Page canvas */}
        <main id="main-content" className="flex-1 px-4 py-5 lg:px-7 lg:py-7 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Compact branded footer */}
        <footer
          className="no-print border-t px-4 lg:px-7 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-surface)",
            color: "var(--fg-muted)",
          }}
        >
          <Link href="/" className="flex items-center gap-2 font-semibold" style={{ color: "var(--fg-primary)" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo-emblem-light.png"
              alt=""
              className="kac-emblem-img-light h-5 w-auto object-contain"
              aria-hidden="true"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo-emblem.png"
              alt=""
              className="kac-emblem-img-dark h-5 w-auto object-contain"
              aria-hidden="true"
            />
            <span>{SHOP_INFO.name}</span>
          </Link>
          <span>{SHOP_INFO.shortAddress}</span>
        </footer>
      </div>

      <ConfirmDialog
        open={logoutBlockMessage !== null}
        title="Confirm & Save Required Before Sign Out"
        description={logoutBlockMessage ?? ""}
        confirmLabel={pathname === "/sales/new" ? "Back to Counter Sheet" : "Go to New Sale Memo"}
        cancelLabel="Stay Signed In"
        variant="primary"
        onCancel={() => setLogoutBlockMessage(null)}
        onConfirm={() => {
          setLogoutBlockMessage(null);
          setMobileOpen(false);
          if (pathname === "/sales/new") {
            const btn = document.getElementById("confirm-save-btn");
            btn?.scrollIntoView({ behavior: "smooth", block: "center" });
            btn?.focus();
          } else {
            router.push("/sales/new");
          }
        }}
      />
      </div>
    </ReadOnlyProvider>
  );
}
