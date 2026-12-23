const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * Returns today's date as YYYY-MM-DD in Asia/Dhaka time zone.
 */
export function todayInDhaka(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Returns the current wall-clock time formatted in Asia/Dhaka (e.g. "02:45 PM").
 */
export function nowTimeInDhaka(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(now);
}

export function isValidIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

export function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const [yStr = "2026", mStr = "01", dStr = "01"] = iso.split("-");
  return {
    year: Number(yStr),
    month: Number(mStr),
    day: Number(dStr),
  };
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatDateDisplay(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  if (!isValidIsoDate(trimmed)) return trimmed;
  const { year, month, day } = parseIsoParts(trimmed);
  const mLabel = MONTH_SHORT[month - 1] ?? "Jan";
  return `${String(day).padStart(2, "0")} ${mLabel} ${year}`;
}

export function formatMonthName(iso: string): string {
  if (!isValidIsoDate(iso)) return "";
  const { month } = parseIsoParts(iso);
  return MONTH_LONG[month - 1] ?? "";
}

export function firstOfMonth(iso: string): string {
  const { year, month } = parseIsoParts(iso);
  return toIsoDate(year, month, 1);
}

export function endOfMonth(year: number, month: number): string {
  return toIsoDate(year, month, daysInMonth(year, month));
}

export function shiftMonths(iso: string, deltaMonths: number): string {
  const { year, month, day } = parseIsoParts(iso);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const maxDay = daysInMonth(newYear, newMonth);
  return toIsoDate(newYear, newMonth, Math.min(day, maxDay));
}

export function lastFullMonthRange(today: string): { startDate: string; endDate: string } {
  const prevFirst = shiftMonths(firstOfMonth(today), -1);
  const { year, month } = parseIsoParts(prevFirst);
  return {
    startDate: prevFirst,
    endDate: endOfMonth(year, month),
  };
}

export function currentMonthToDateRange(today: string): { startDate: string; endDate: string } {
  return {
    startDate: firstOfMonth(today),
    endDate: today,
  };
}

/**
 * Active payroll period in Kings Auto Complex: 15th to 14th containing `today`.
 * Days 1–14 belong to (prev month 15th → current month 14th);
 * Days 15–31 belong to (current month 15th → next month 14th).
 */
export function defaultSalaryPeriod(today: string): { startDate: string; endDate: string } {
  const { year, month, day } = parseIsoParts(today);
  if (day < 15) {
    const prevMonthFirst = shiftMonths(toIsoDate(year, month, 1), -1);
    const prevParts = parseIsoParts(prevMonthFirst);
    return {
      startDate: toIsoDate(prevParts.year, prevParts.month, 15),
      endDate: toIsoDate(year, month, 14),
    };
  }
  const nextMonthFirst = shiftMonths(toIsoDate(year, month, 1), 1);
  const nextParts = parseIsoParts(nextMonthFirst);
  return {
    startDate: toIsoDate(year, month, 15),
    endDate: toIsoDate(nextParts.year, nextParts.month, 14),
  };
}

/**
 * Safely resolves URL query `?start=&end=` against a fallback window,
 * guaranteeing `startDate <= endDate` even with partial or invalid params.
 */
export function resolveDateRangeParams(
  params: { start?: string; end?: string },
  fallback: { startDate: string; endDate: string }
): { startDate: string; endDate: string } {
  const pStart = isValidIsoDate(params.start) ? params.start : null;
  const pEnd = isValidIsoDate(params.end) ? params.end : null;
  let startDate = fallback.startDate;
  let endDate = fallback.endDate;

  if (pStart && pEnd) {
    if (pStart <= pEnd) {
      startDate = pStart;
      endDate = pEnd;
    }
  } else if (pStart) {
    startDate = pStart;
    endDate = pStart <= fallback.endDate ? fallback.endDate : pStart;
  } else if (pEnd) {
    endDate = pEnd;
    startDate = fallback.startDate <= pEnd ? fallback.startDate : pEnd;
  }

  return startDate <= endDate ? { startDate, endDate } : fallback;
}

/**
 * Returns the 12 calendar month windows ending with the month containing `endDate`.
 */
export function getLast12MonthWindows(endDate: string): Array<{
  year: number;
  month: number;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
}> {
  const anchorFirst = firstOfMonth(endDate);
  const windows = [];
  for (let offset = -11; offset <= 0; offset++) {
    const start = shiftMonths(anchorFirst, offset);
    const { year, month } = parseIsoParts(start);
    windows.push({
      year,
      month,
      label: MONTH_LONG[month - 1] ?? "",
      shortLabel: `${MONTH_SHORT[month - 1] ?? ""} ${String(year).slice(-2)}`,
      startDate: start,
      endDate: endOfMonth(year, month),
    });
  }
  return windows;
}

export type DatePreset = "today" | "this-month" | "last-month" | "salary-period";

export function resolveDatePreset(
  preset: DatePreset,
  today: string
): { startDate: string; endDate: string } {
  switch (preset) {
    case "today":
      return { startDate: today, endDate: today };
    case "this-month":
      return currentMonthToDateRange(today);
    case "last-month":
      return lastFullMonthRange(today);
    case "salary-period":
      return defaultSalaryPeriod(today);
  }
}
