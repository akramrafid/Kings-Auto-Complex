---
name: Kings Auto Complex
description: Precision Automotive Atelier Specification Folio for offline workshop counter POS, payroll, inventory, and dealership A4 paperwork.
colors:
  forged-brass: "#f0be28"
  forged-brass-hover: "#e2af19"
  bronze-ink: "#7c5600"
  brass-wash: "#fcf4d9"
  obsidian-rail: "#111214"
  obsidian-surface: "#1a1c20"
  obsidian-border: "#2a2d34"
  alabaster-canvas: "#f5f4f0"
  folio-white: "#ffffff"
  steel-subtle: "#eceae2"
  steel-hairline: "#dedbd1"
  steel-strong: "#c5c1b4"
  carbon-ink: "#141619"
  graphite-secondary: "#43474f"
  slate-muted: "#5d626c"
  night-canvas: "#0d0d0e"
  night-surface: "#141416"
  night-subtle: "#1b1b1d"
  night-hairline: "#28282b"
  night-strong: "#3e3e42"
  status-cash-fg: "#0f5c38"
  status-cash-bg: "#e7f5ee"
  status-bkash-fg: "#9c1654"
  status-bkash-bg: "#fce9f2"
  status-nagad-fg: "#a43f00"
  status-nagad-bg: "#fff1e5"
  status-card-fg: "#184994"
  status-card-bg: "#e8f0fc"
  status-unpaid-fg: "#9f1818"
  status-unpaid-bg: "#fdecec"
typography:
  display:
    fontFamily: "Hanken Grotesk, Noto Sans Bengali, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Hanken Grotesk, Noto Sans Bengali, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Hanken Grotesk, Noto Sans Bengali, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Hanken Grotesk, Noto Sans Bengali, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "normal"
  label:
    fontFamily: "Hanken Grotesk, Noto Sans Bengali, system-ui, sans-serif"
    fontSize: "0.7rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.07em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "normal"
rounded:
  sheet: "2px"
  control: "3px"
  dialog: "10px"
  pill: "4px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.forged-brass}"
    textColor: "{colors.obsidian-rail}"
    rounded: "{rounded.control}"
    padding: "9px 15px"
  button-primary-hover:
    backgroundColor: "{colors.forged-brass-hover}"
  button-dark:
    backgroundColor: "{colors.obsidian-rail}"
    textColor: "{colors.alabaster-canvas}"
    rounded: "{rounded.control}"
    padding: "9px 15px"
  button-secondary:
    backgroundColor: "{colors.folio-white}"
    textColor: "{colors.carbon-ink}"
    rounded: "{rounded.control}"
    padding: "9px 15px"
  folio-sheet:
    backgroundColor: "{colors.folio-white}"
    textColor: "{colors.carbon-ink}"
    rounded: "{rounded.sheet}"
  input-field:
    backgroundColor: "{colors.folio-white}"
    textColor: "{colors.carbon-ink}"
    rounded: "{rounded.control}"
    padding: "8px 11px"
---

# Design System: Kings Auto Complex

## Overview

**Creative North Star: "Precision Automotive Atelier Specification Folio"**

Kings Auto Complex's visual system translates the physical discipline of a flagship automotive dealership's service reception folio—uncoated warm alabaster specification sheets divided by crisp 1px architectural steel hairlines, anchored against a deep obsidian carbon command rail carrying the shop's crown-and-wrench mark and forged brass-gold action plates. Designed in Operate mode for busy `1366×768` counter PCs under bright workshop fluorescent lighting, the interface puts scannability, keyboard speed, and financial accuracy ahead of decorative ornament.

The system explicitly refuses generic SaaS template tropes: no floating rounded card grids separated by gray gutters, no dark KPI hero-metric banners with duplicated action rows, no decorative kickers or eyebrows above headings, and no low-contrast bright yellow typography on white paper. An intentional neutral obsidian Carbon Night-Shift mode serves evening review shifts without drifting into blue-tinted slate, while `@media print` always snaps every document to pure black-on-white A4 portrait dealership paperwork carrying the bilingual letterhead banner (`Kings Auto Complex` / `কিংস অটো কমপ্লেক্স`).

**Key Characteristics:**
- Continuous `1px` steel hairline-ruled folio sheets (`2px` architectural corners) instead of soft-shadowed floating card grids
- Deep obsidian left command rail (`224px` desktop, slide-over drawer on mobile) paired with a single sticky top utility strip (`Ctrl+K` search + 4 quick actions)
- Strict tabular Bangladeshi Taka (`৳ 1,23,456.00`) lakh-grouped numeric alignment across every register and statement
- Single-glance five-channel payment status coding (Cash, bKash, Nagad, Card, Unpaid) consistent across tables, summaries, and mobile rows
- Zero runtime CDN dependencies: self-hosted Google fonts bundled at build time, local brand rasters, pure SVG charts

## Colors

A disciplined warm-neutral workshop palette anchored by obsidian carbon and forged brass-gold, paired with high-contrast semantic payment channel colors.

### Primary
- **Forged Brass** (`forged-brass`): Used strictly as a filled plate under obsidian dark ink for primary counter actions (New Sale, Confirm & Save, Sign In, active nav item) and net-profit bars in charts. Never placed as light text on white paper.
- **Bronze Ink** (`bronze-ink`): Darkened gold register meeting WCAG AA contrast (> 6:1) wherever gold-accented links, inline totals, or highlights appear on light alabaster or white sheets.
- **Brass Wash** (`brass-wash`): Subtle warm highlight band for returning-customer vehicle lookup matches inside active memo rows.

### Secondary
- **Obsidian Rail** (`obsidian-rail`) & **Obsidian Surface** (`obsidian-surface`): Structural navigation rail, reversed daily settlement ledger plate, and memo checkout bar. Anchors brand authority matching `sign.jpg` and `logo_zoom.jpg`.

### Neutral
- **Alabaster Canvas** (`alabaster-canvas`): Warm uncoated daylight page ground (`#F5F4F0`) that reduces eye fatigue during long counter shifts.
- **Folio White** (`folio-white`): Primary active specification sheet surface (`#FFFFFF`).
- **Steel Subtle** (`steel-subtle`): Table header fills, section title bands, and footer total strips.
- **Steel Hairline** (`steel-hairline`) & **Steel Strong** (`steel-strong`): `1px` architectural grid rules dividing folio regions, ledger columns, and inputs.
- **Carbon Ink** (`carbon-ink`), **Graphite Secondary** (`graphite-secondary`), and **Slate Muted** (`slate-muted`): Three-tier text hierarchy on light surfaces, all passing WCAG 2.2 AA contrast.
- **Carbon Night-Shift** (`night-canvas` through `night-strong`): Neutral dark obsidian surfaces (`#0D0D0E` / `#141416` / `#1B1B1D` / `#28282B`) derived directly from `#111214` with zero cool blue-slate drift.

### Semantic Payment & State Tokens
- **Cash / Paid** (`status-cash-fg` on `status-cash-bg`): Forest emerald indicating settled cash or completed payroll.
- **bKash** (`status-bkash-fg` on `status-bkash-bg`): Deep magenta-rose matching Bangladesh's bKash brand register.
- **Nagad** (`status-nagad-fg` on `status-nagad-bg`): Burnt orange matching Nagad and partial/remaining payroll states.
- **Card** (`status-card-fg` on `status-card-bg`): Crisp cobalt for card terminal settlements.
- **Unpaid / Danger** (`status-unpaid-fg` on `status-unpaid-bg`): High-contrast crimson for unpaid dues, deficits, and destructive delete controls.

### Named Rules
**The Brass-On-Obsidian Rule.** Bright forged brass (`#F0BE28`) is reserved exclusively for dark-ink button fills, dark-surface numerals, and active sidebar plates. On light sheets, gold-register text always steps down to Bronze Ink (`#7C5600`) to protect readability.

**The Neutral Carbon Rule.** Dark mode stays strictly within neutral warm-charcoal obsidian derived from `#111214`; cool blue-slate dark tones are prohibited.

## Typography

**Primary UI & Heading Font:** `Hanken Grotesk` (self-hosted via `next/font/google`, weights 400, 500, 600, 700)
**Bengali & Taka Glyph Fallback:** `Noto Sans Bengali` (self-hosted via `next/font/google`, weights 400, 600, 700 — guarantees crisp rendering of `৳` U+09F3 and `কিংস অটো কমপ্লেক্স`)
**Code & Ledger ID Font:** `JetBrains Mono` (self-hosted via `next/font/google`, weights 400, 500, 600 — used strictly for Memo `#`, Order `#`, registration plates, phone numbers, keyboard shortcut caps, and chart axes)

**Character:** Industrial European grotesque clarity tuned for high-density workshop registers—fixed `rem` hierarchy rather than oversized marketing fluid scaling, paired with strict tabular numerals (`font-variant-numeric: tabular-nums`) on every financial amount.

### Hierarchy
- **Display** (`700`, `2rem` / `32px`, `line-height: 1.15`, `tracking: -0.025em`): Login cover statement and focal settlement totals.
- **Headline** (`700`, `1.5rem` / `24px`, `line-height: 1.2`, `tracking: -0.02em`): Primary page titles (`New Sale Memo`, `Counter Operations Ledger`, `Monthly Cash Sale & Profit Statement`).
- **Title** (`700`, `1.0625rem`–`1.125rem`, `line-height: 1.3`): Ruled folio section headings (`12-Month Profit Trajectory`, `Recent Sale Memos`, `Month-to-Date Reconciliation`).
- **Body** (`400`/`500`, `0.875rem` / `14px`, `line-height: 1.45`): Ledger rows, form controls, and operational descriptions.
- **Label** (`700`, `0.7rem` / `11.2px`, `tracking: 0.07em`, uppercase): Table column headers, rail group dividers, and form labels.

### Named Rules
**The Zero-Kicker Rule.** Headings carry their own weight without decorative eyebrow labels above them. Never place uppercase micro-kickers above page or section headings.

**The Tabular Taka Rule.** Every monetary amount uses `.num` (`tabular-nums`, right-aligned in tables) formatted by `formatTaka()` with Indian/Bangladeshi lakh grouping (`৳ 1,23,456.00`).

## Layout

- **Desktop Counter Target (`1366×768`):** Persistent full-height `224px` (`w-56`) obsidian left command rail (inner nav sticky at `h-screen`, compact spacing so all 16 workshop links fit without clipping) alongside a `56px` sticky top utility bar and a `max-w-[1440px]` workspace canvas.
- **Folio Grid Discipline:** Multi-section screens (such as the Dashboard) share a single unified `1px` outer border and interior steel dividers (`grid-cols-1 xl:grid-cols-12` with `8 + 4` split and `divide-y` / `xl:border-r`) rather than detached floating cards.
- **Mobile Owner View (`390×844`):** Command rail collapses to an accessible slide-over drawer triggered by the top-bar menu button (`lg:hidden`). Dense tables switch to hairline-ruled stacked rows exposing Memo `#`, Vehicle, Status pills, and Paid amounts cleanly; daily settlement metrics form a balanced `2×2` grid; charts render via a dedicated `340×190` mobile SVG viewBox keeping axis labels ≥10px.
- **A4 Portrait Print (`@media print`):** `@page { size: A4 portrait; margin: 10mm; }`. Hides `.no-print` chrome, renders `sign.jpg` letterhead crisp at top, repeats `thead` across page breaks, prevents mid-row splits, and strips input borders for dealership-grade stationery.

## Elevation & Depth

Surfaces are flat by default; depth is established through `1px` steel hairlines and tonal contrast between Alabaster Canvas, Folio White, Steel Subtle, and Obsidian Rail rather than drop shadows.

- **Rest State:** Zero box shadow on folio sheets, tables, and form containers.
- **Elevated Overlays Only:** Subtle structural shadows (`--shadow-md`) are reserved strictly for native `<dialog>` confirmation modals, the `Ctrl+K` command palette, and toast notifications.

### Named Rules
**The Flat-Folio Rule.** Data containers never float with decorative drop shadows. Hierarchy comes from `1px` architectural hairlines, reversed obsidian plates, and typographic scale.

## Shapes

- **Architectural Precision Corners:** Folio sheets use sharp `2px` corners (`rounded-[2px]`); interactive buttons and form inputs use `3px` corners (`rounded-[3px]`); status badges use `4px` pills; modal dialogs use `10px`.
- **Consistent Hairlines:** Every divider, table row rule, and input stroke is strictly `1px solid` (`--border-subtle` or `--border-strong`). Decorative colored `border-left` / `border-right` accent stripes (> `1px`) are banned.

## Components

### Buttons
Consistent `3px` architectural rectangles with crisp `140ms` state transitions and tactile `1px` press feedback.
- **Primary (`.kac-btn-primary`):** Forged Brass fill (`#F0BE28`), Obsidian ink (`#111214`), `9px 15px` padding.
- **Dark (`.kac-btn-dark`):** Obsidian Rail fill, Alabaster text—used for high-salience secondary actions like `Print A4`.
- **Secondary (`.kac-btn-secondary`):** Folio White fill, `1px` Steel Strong border, Carbon Ink text.
- **Danger (`.kac-btn-danger`):** Crimson soft fill (`--danger-soft`), deep crimson text (`--danger-fg`), transitioning to solid crimson on hover; always opens a native `<dialog>` confirmation naming the target record.

### Status Badges
Inline `4px` bordered pills with a `6px` status indicator dot and semantic pair tokens (`Cash`, `bKash`, `Nagad`, `Card`, `Unpaid`, `Paid`, `Remaining`, `Inactive`).

### Folio Sheets & Tables
- **`.kac-sheet`:** Flat `1px` bordered container (`2px` radius) inside `@layer components` so Tailwind utilities compose cleanly.
- **`.kac-table`:** Full-width `1px` hairline-ruled tables with `Steel Subtle` uppercase `11.2px` headers, right-aligned tabular numeric columns, subtle row hover tint, and bold `tfoot` summary bars.

### Inputs & Paired POS Grid
- **`.kac-input` / `.kac-select` / `.kac-textarea`:** `1px` Steel Strong border, `3px` radius, Bronze/Gold focus ring (`2px` glow), crimson invalid ring (`aria-invalid="true"`).
- **Sale Memo Two-Tier Paired Grid:** Seven balanced columns pairing `Staff & Mobile`, `Vehicle · Color · Reg`, `Service`, `Total & Disc %`, `Paid & Due`, and `Status & Row` so 11-digit BD mobile numbers, full staff/service labels, and registration strings never clip at `1366×768`.

### Navigation & Command Palette
- **Obsidian Left Rail:** Full-height dark rail with 6 labeled workshop groups (`Overview`, `Counter`, `Money`, `Inventory`, `Setup`, `Reports`), Forged Brass active indicator, and compact `@username` + `Out` footer. Zero hover-only dropdown menus.
- **Top Utility Strip & `Ctrl+K` Search:** Single authoritative row for global search across memos, job cards, staff, services, and parts, plus 4 counter quick actions (`New Sale`, `Job Card`, `Estimate`, `Expense`) and Light/Dark theme toggle.

### Dealership A4 Letterhead (`PrintLetterhead`)
Displays `sign.jpg` (black banner with yellow car silhouette, `KING'S AUTO COMPLEX`, and `কিংস অটো কমপ্লেক্স`) above underlined document title, shop name, and Chattogram address on Estimates, Job Cards, Monthly Statements, Month-to-Month Statements, and printable date-range reports.

## Do's and Don'ts

### Do:
- **Do** keep all shared primitive rules (`.kac-sheet`, `.kac-btn`, `.kac-input`, `.kac-table`) inside `@layer components` so Tailwind utility overrides always win predictably.
- **Do** format every Taka figure through `formatTaka()` with `.num` tabular figures and right alignment inside tables.
- **Do** route every destructive delete through the native `<dialog>` `ConfirmDialog` naming the exact record, and deactivate rather than delete Staff or Services with historical records.
- **Do** theme browser surfaces (`::selection`, `caret-color`, `:focus-visible`, custom scrollbars) and honor `prefers-reduced-motion`.
- **Do** use "Staff" and "Expenses" across all UI labels and statement headers while keeping legacy `main_stuff` / `main_cost` SQLite tables intact.

### Don't:
- **Don't** place kickers or eyebrow labels above headings.
- **Don't** wrap dashboard sections in disconnected `8px`-rounded SaaS cards with drop shadows or duplicate top-bar quick actions inside page headers.
- **Don't** use bright yellow/gold text (`#F0BE28`) directly on light alabaster or white backgrounds—always use Bronze Ink (`#7C5600`) on light surfaces.
- **Don't** drift dark mode into blue-tinted slate; stay within neutral warm-obsidian carbon derived from `#111214`.
- **Don't** load runtime CDN fonts, CSS, or scripts—everything must run 100% offline on the shop PC.
