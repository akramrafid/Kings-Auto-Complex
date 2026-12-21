"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
  LogOut,
  Menu,
  X,
  Plus,
  Sun,
  Moon,
} from "@/components/ui/icons";
import { logoutAction } from "@/app/actions/auth";
import { SHOP_INFO } from "@/lib/constants";
import { CommandSearch } from "@/components/layout/command-search";
import { WorkshopAssistant } from "@/components/layout/workshop-assistant";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  matchPrefix?: string;
  exact?: boolean;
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
      { label: "New Sale Memo", href: "/sales/new", icon: <Receipt className="h-4 w-4" />, exact: true },
      { label: "Sales Ledger", href: "/sales", icon: <ListOrdered className="h-4 w-4" />, exact: true },
      { label: "Job Cards", href: "/job-cards", icon: <ClipboardList className="h-4 w-4" />, matchPrefix: "/job-cards" },
      { label: "Estimate / Quote", href: "/estimates/new", icon: <FileText className="h-4 w-4" />, matchPrefix: "/estimates" },
    ],
  },
  {
    title: "Money",
    items: [
      { label: "Customer Dues", href: "/dues", icon: <HandCoins className="h-4 w-4" />, matchPrefix: "/dues" },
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
    ],
  },
];

export function AppShell({
  user,
  children,
}: {
  user: { username: string; displayName: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeOverride, setThemeOverride] = useState<"light" | "dark" | null>(null);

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
              Kings Auto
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
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div
              className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.13em]"
              style={{ color: "var(--rail-muted)" }}
            >
              {group.title}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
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
        ))}
      </nav>

      {/* Compact single-strip Account & Sign Out footer */}
      <div
        className="px-2.5 py-2.5 border-t flex items-center justify-between gap-1.5 shrink-0"
        style={{ borderColor: "var(--rail-border)", backgroundColor: "var(--rail-surface)" }}
      >
        <Link
          href="/account"
          onClick={onNavigate}
          aria-current={pathname === "/account" ? "page" : undefined}
          data-active={pathname === "/account" ? "true" : undefined}
          className="kac-rail-link min-w-0 flex-1 py-1.5"
        >
          <KeyRound className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-semibold text-xs">@{user.username}</span>
        </Link>

        <form action={logoutAction}>
          <button
            type="submit"
            title="Sign out"
            className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer hover:bg-white/10 hover:text-white"
            style={{ color: "var(--rail-muted)" }}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Out</span>
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex items-stretch">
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
        <header className="no-print kac-topbar sticky top-0 z-30 h-15 border-b flex items-center gap-3 px-4 lg:px-7">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="lg:hidden kac-btn kac-btn-secondary kac-btn-sm p-2"
          >
            <Menu className="h-4 w-4" />
          </button>

          <CommandSearch />

          <div className="hidden md:flex items-center gap-2 ml-auto">
            <Link href="/sales/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-3.5 w-3.5" />
              New Sale
            </Link>
            <div
              className="flex items-center gap-1 p-1 rounded-[9px] border"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <Link href="/job-cards/new" className="kac-btn kac-btn-ghost kac-btn-sm py-1.5 px-2.5 text-xs">
                Job Card
              </Link>
              <Link href="/estimates/new" className="kac-btn kac-btn-ghost kac-btn-sm py-1.5 px-2.5 text-xs">
                Estimate
              </Link>
              <Link href="/expenses/new" className="kac-btn kac-btn-ghost kac-btn-sm py-1.5 px-2.5 text-xs">
                Expense
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-1.5 ml-auto md:ml-1">
            <WorkshopAssistant />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light workspace" : "Switch to dark night-shift mode"}
              title={theme === "dark" ? "Light workspace" : "Dark night-shift mode"}
              className="kac-btn kac-btn-secondary kac-btn-sm h-9 w-9 p-0"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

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
    </div>
  );
}
