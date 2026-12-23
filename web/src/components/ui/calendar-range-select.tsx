"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DateRange } from "react-day-picker";
import { Calendar as CalendarIcon, CalendarRange as CalendarRangeIcon, X } from "@/components/ui/icons";
import { Calendar } from "@/components/ui/calendar-range-select-utils/calendar";

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseIsoDateLocal(value: string | undefined | null): Date | undefined {
  if (!value) return undefined;
  const m = ISO_RE.exec(value.trim());
  if (!m) return undefined;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
    return undefined;
  }
  return dt;
}

export function formatDateToIsoLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatReadableShort(date: Date | undefined): string {
  if (!date) return "—";
  const d = String(date.getDate()).padStart(2, "0");
  return `${d} ${MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`;
}

function getDhakaTodayLocal(): Date {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parseIsoDateLocal(iso) ?? new Date();
}

function countInclusiveDays(from: Date | undefined, to: Date | undefined): number {
  if (!from || !to) return 0;
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.max(1, Math.round(Math.abs(b - a) / 86_400_000) + 1);
}

function cx(...parts: Array<string | undefined | false | null>): string {
  return parts.filter(Boolean).join(" ");
}

interface PopoverCoords {
  top: number;
  left: number;
  openAbove: boolean;
}

function useFloatingPopover(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  popoverRef: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  estimatedWidth = 316,
  estimatedHeight = 408
) {
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const width = Math.min(estimatedWidth, window.innerWidth - 16);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    setCoords({
      top: openAbove ? rect.top - 6 : rect.bottom + 6,
      left,
      openAbove,
    });
  }, [anchorRef, estimatedHeight, estimatedWidth]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(updatePosition);
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, onClose, open, popoverRef, updatePosition]);

  return coords;
}

/**
 * Controlled inline Range Select Calendar (adapted from @shadcnspace / 21st.dev).
 */
export interface CalendarRangeSelectProps {
  selected?: DateRange;
  month?: Date;
  onMonthChange?: (month: Date) => void;
  onSelect?: (range: DateRange | undefined, triggerDate?: Date) => void;
  className?: string;
}

export function CalendarRangeSelect({
  selected,
  month,
  onMonthChange,
  onSelect,
  className,
}: CalendarRangeSelectProps) {
  return (
    <Calendar
      mode="range"
      month={month}
      onMonthChange={onMonthChange}
      defaultMonth={selected?.from}
      selected={selected}
      onSelect={(range, triggerDate) => onSelect?.(range, triggerDate)}
      className={className}
    />
  );
}

/**
 * Single-date field backed by the Kings Auto Complex Range Select Calendar system.
 * Preserves native keyboard ISO entry (YYYY-MM-DD), form `name` submission, and <label htmlFor>.
 */
export interface DatePickerFieldProps {
  id: string;
  name?: string;
  value: string;
  onChange: (nextIso: string) => void;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  compact?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function DatePickerField({
  id,
  name,
  value,
  onChange,
  required = false,
  disabled = false,
  invalid = false,
  clearable = false,
  compact = false,
  placeholder = "YYYY-MM-DD",
  ariaLabel,
  className,
}: DatePickerFieldProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const selectedDate = useMemo(() => parseIsoDateLocal(value), [value]);
  const [month, setMonth] = useState<Date>(() => selectedDate ?? getDhakaTodayLocal());

  const close = useCallback(() => setOpen(false), []);
  const coords = useFloatingPopover(open, anchorRef, popoverRef, close, 312, 398);

  const openCalendar = () => {
    if (disabled) return;
    setMonth(parseIsoDateLocal(value) ?? getDhakaTodayLocal());
    setOpen(true);
  };

  return (
    <div
      ref={anchorRef}
      className={cx("kac-date-shell", compact && "kac-date-shell-compact", className)}
      data-open={open ? "true" : undefined}
      data-invalid={invalid ? "true" : undefined}
    >
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={value}
        required={required}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onClick={() => {
          if (!open && !disabled) openCalendar();
        }}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          const parsed = parseIsoDateLocal(next);
          if (parsed) setMonth(parsed);
        }}
        className="kac-date-input num"
      />
      {clearable && value && !disabled ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange("");
          }}
          aria-label="Clear date"
          className="no-print kac-date-iconbtn"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
      <button
        type="button"
        disabled={disabled}
        onClick={() => (open ? close() : openCalendar())}
        aria-label="Open calendar"
        aria-expanded={open}
        aria-haspopup="dialog"
        className="no-print kac-date-iconbtn kac-date-calbtn"
      >
        <CalendarIcon className="h-3.5 w-3.5" />
      </button>

      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Choose date"
              className="no-print kac-calendar-popover"
              style={{
                top: coords.top,
                left: coords.left,
                transform: coords.openAbove ? "translateY(-100%)" : undefined,
              }}
            >
              <div className="kac-cal-header">
                <div className="flex items-center gap-1.5 min-w-0">
                  <CalendarIcon className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--gold-text)" }} />
                  <span className="text-xs font-bold truncate" style={{ color: "var(--fg-primary)" }}>
                    {selectedDate ? formatReadableShort(selectedDate) : "Select date"}
                  </span>
                </div>
                <span className="text-[11px] font-mono" style={{ color: "var(--fg-muted)" }}>
                  {value || "YYYY-MM-DD"}
                </span>
              </div>

              <div className="p-2.5">
                <Calendar
                  mode="single"
                  month={month}
                  onMonthChange={setMonth}
                  selected={selectedDate}
                  onSelect={(day) => {
                    if (!day) return;
                    onChange(formatDateToIsoLocal(day));
                    setMonth(day);
                    close();
                  }}
                />
              </div>

              <div className="kac-cal-footer">
                <button
                  type="button"
                  onClick={() => {
                    const today = getDhakaTodayLocal();
                    onChange(formatDateToIsoLocal(today));
                    setMonth(today);
                    close();
                  }}
                  className="kac-cal-footbtn"
                >
                  Today
                </button>
                <div className="flex items-center gap-1.5">
                  {clearable ? (
                    <button
                      type="button"
                      onClick={() => {
                        onChange("");
                        close();
                      }}
                      className="kac-cal-footbtn"
                    >
                      Clear
                    </button>
                  ) : null}
                  <button type="button" onClick={close} className="kac-cal-footbtn kac-cal-footbtn-primary">
                    Done
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

/**
 * Paired Start + End Date Range Picker backed by the @shadcnspace Range Select Calendar.
 * Supports controlled values OR uncontrolled `defaultStart` / `defaultEnd` for native GET forms.
 */
export interface DateRangePickerProps {
  startId: string;
  endId: string;
  startLabel?: string;
  endLabel?: string;
  startName?: string;
  endName?: string;
  startValue?: string;
  endValue?: string;
  defaultStartValue?: string;
  defaultEndValue?: string;
  onStartChange?: (nextIso: string) => void;
  onEndChange?: (nextIso: string) => void;
  onRangeChange?: (startIso: string, endIso: string) => void;
  onApply?: (startIso: string, endIso: string) => void;
  applyLabel?: string;
  required?: boolean;
  clearable?: boolean;
  compact?: boolean;
  srOnlyLabels?: boolean;
  layout?: "inline" | "grid";
  labelClassName?: string;
  className?: string;
}

export function DateRangePicker({
  startId,
  endId,
  startLabel = "Start Date",
  endLabel = "End Date",
  startName,
  endName,
  startValue,
  endValue,
  defaultStartValue = "",
  defaultEndValue = "",
  onStartChange,
  onEndChange,
  onRangeChange,
  onApply,
  applyLabel = "Apply Range",
  required = false,
  clearable = false,
  compact = false,
  srOnlyLabels = false,
  layout = "inline",
  labelClassName,
  className,
}: DateRangePickerProps) {
  const isControlled = startValue !== undefined || endValue !== undefined;
  const [innerStart, setInnerStart] = useState(defaultStartValue);
  const [innerEnd, setInnerEnd] = useState(defaultEndValue);

  const start = isControlled ? (startValue ?? "") : innerStart;
  const end = isControlled ? (endValue ?? "") : innerEnd;

  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [anchorStart, setAnchorStart] = useState<Date | undefined>(undefined);

  const parsedStart = useMemo(() => parseIsoDateLocal(start), [start]);
  const parsedEnd = useMemo(() => parseIsoDateLocal(end), [end]);

  const [month, setMonth] = useState<Date>(
    () => parsedStart ?? parsedEnd ?? getDhakaTodayLocal()
  );

  const commitStart = useCallback(
    (next: string) => {
      if (!isControlled) setInnerStart(next);
      onStartChange?.(next);
    },
    [isControlled, onStartChange]
  );

  const commitEnd = useCallback(
    (next: string) => {
      if (!isControlled) setInnerEnd(next);
      onEndChange?.(next);
    },
    [isControlled, onEndChange]
  );

  const commitBoth = useCallback(
    (nextStart: string, nextEnd: string) => {
      if (!isControlled) {
        setInnerStart(nextStart);
        setInnerEnd(nextEnd);
      }
      if (onRangeChange) {
        onRangeChange(nextStart, nextEnd);
      } else {
        onStartChange?.(nextStart);
        onEndChange?.(nextEnd);
      }
    },
    [isControlled, onEndChange, onRangeChange, onStartChange]
  );

  const close = useCallback(() => {
    setOpen(false);
    setPickingEnd(false);
    setAnchorStart(undefined);
  }, []);

  const coords = useFloatingPopover(open, anchorRef, popoverRef, close, 320, 424);

  const openCalendar = (focusDate?: Date) => {
    setPickingEnd(false);
    setAnchorStart(undefined);
    setMonth(focusDate ?? parsedStart ?? parsedEnd ?? getDhakaTodayLocal());
    setOpen(true);
  };

  const selectedRange: DateRange | undefined = useMemo(() => {
    if (pickingEnd && anchorStart) {
      return { from: anchorStart, to: undefined };
    }
    if (!parsedStart && !parsedEnd) return undefined;
    if (parsedStart && parsedEnd && parsedStart > parsedEnd) {
      return { from: parsedEnd, to: parsedStart };
    }
    return { from: parsedStart ?? parsedEnd, to: parsedEnd ?? parsedStart };
  }, [anchorStart, parsedEnd, parsedStart, pickingEnd]);

  const handleRangeSelect = (_nextRange: DateRange | undefined, triggerDate?: Date) => {
    if (!triggerDate) return;
    if (!pickingEnd) {
      const iso = formatDateToIsoLocal(triggerDate);
      setAnchorStart(triggerDate);
      setPickingEnd(true);
      commitBoth(iso, iso);
      return;
    }

    const first = anchorStart ?? triggerDate;
    const [from, to] = triggerDate < first ? [triggerDate, first] : [first, triggerDate];
    setPickingEnd(false);
    setAnchorStart(undefined);
    commitBoth(formatDateToIsoLocal(from), formatDateToIsoLocal(to));
  };

  const dayCount =
    pickingEnd && anchorStart
      ? 1
      : parsedStart && parsedEnd && parsedStart <= parsedEnd
        ? countInclusiveDays(parsedStart, parsedEnd)
        : 0;

  return (
    <div
      ref={anchorRef}
      className={cx(
        layout === "grid"
          ? "grid grid-cols-1 sm:grid-cols-2 gap-3 items-end"
          : "flex flex-wrap items-end gap-2",
        className
      )}
    >
      <div className={layout === "grid" ? "min-w-0" : "min-w-0 flex-1 sm:flex-initial"}>
        <label
          htmlFor={startId}
          className={
            srOnlyLabels
              ? "sr-only"
              : cx("block text-xs font-semibold mb-1", labelClassName)
          }
          style={srOnlyLabels ? undefined : { color: "var(--fg-secondary)" }}
        >
          {startLabel}
        </label>
        <div
          className={cx("kac-date-shell", compact && "kac-date-shell-compact")}
          data-open={open ? "true" : undefined}
        >
          <input
            id={startId}
            name={startName}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={start}
            required={required}
            placeholder="YYYY-MM-DD"
            onClick={() => {
              if (!open) openCalendar(parsedStart);
            }}
            onChange={(e) => {
              const next = e.target.value;
              commitStart(next);
              const parsed = parseIsoDateLocal(next);
              if (parsed) setMonth(parsed);
            }}
            className="kac-date-input num"
          />
          <button
            type="button"
            onClick={() => (open ? close() : openCalendar(parsedStart))}
            aria-label="Pick range start"
            aria-expanded={open}
            aria-haspopup="dialog"
            className="no-print kac-date-iconbtn kac-date-calbtn"
          >
            <CalendarRangeIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className={layout === "grid" ? "min-w-0" : "min-w-0 flex-1 sm:flex-initial"}>
        <label
          htmlFor={endId}
          className={
            srOnlyLabels
              ? "sr-only"
              : cx("block text-xs font-semibold mb-1", labelClassName)
          }
          style={srOnlyLabels ? undefined : { color: "var(--fg-secondary)" }}
        >
          {endLabel}
        </label>
        <div
          className={cx("kac-date-shell", compact && "kac-date-shell-compact")}
          data-open={open ? "true" : undefined}
        >
          <input
            id={endId}
            name={endName}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={end}
            required={required}
            placeholder="YYYY-MM-DD"
            onClick={() => {
              if (!open) openCalendar(parsedEnd ?? parsedStart);
            }}
            onChange={(e) => {
              const next = e.target.value;
              commitEnd(next);
              const parsed = parseIsoDateLocal(next);
              if (parsed) setMonth(parsed);
            }}
            className="kac-date-input num"
          />
          {clearable && (start || end) ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                commitBoth("", "");
              }}
              aria-label="Clear date range"
              className="no-print kac-date-iconbtn"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => (open ? close() : openCalendar(parsedEnd ?? parsedStart))}
            aria-label="Pick range end"
            aria-expanded={open}
            aria-haspopup="dialog"
            className="no-print kac-date-iconbtn kac-date-calbtn"
          >
            <CalendarRangeIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Select date range"
              className="no-print kac-calendar-popover"
              style={{
                top: coords.top,
                left: coords.left,
                transform: coords.openAbove ? "translateY(-100%)" : undefined,
              }}
            >
              <div className="kac-cal-header">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-text)" }}>
                    {pickingEnd ? "Click an end date" : "Selected Range"}
                  </div>
                  <div className="text-xs font-bold truncate mt-0.5 num" style={{ color: "var(--fg-primary)" }}>
                    {pickingEnd && anchorStart
                      ? `${formatReadableShort(anchorStart)} → …`
                      : parsedStart || parsedEnd
                        ? `${formatReadableShort(parsedStart)} → ${formatReadableShort(parsedEnd)}`
                        : "Pick start & end date"}
                  </div>
                </div>
                {dayCount > 0 ? (
                  <span className="kac-cal-pill num">
                    {dayCount} {dayCount === 1 ? "day" : "days"}
                  </span>
                ) : null}
              </div>

              <div className="p-2.5">
                <CalendarRangeSelect
                  selected={selectedRange}
                  month={month}
                  onMonthChange={setMonth}
                  onSelect={handleRangeSelect}
                />
              </div>

              <div className="kac-cal-footer">
                <button
                  type="button"
                  onClick={() => {
                    const today = getDhakaTodayLocal();
                    const iso = formatDateToIsoLocal(today);
                    setPickingEnd(false);
                    setAnchorStart(undefined);
                    setMonth(today);
                    commitBoth(iso, iso);
                  }}
                  className="kac-cal-footbtn"
                >
                  Today
                </button>
                <div className="flex items-center gap-1.5">
                  {clearable ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPickingEnd(false);
                        setAnchorStart(undefined);
                        commitBoth("", "");
                        close();
                      }}
                      className="kac-cal-footbtn"
                    >
                      Clear
                    </button>
                  ) : null}
                  {onApply ? (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        if (start && end) onApply(start, end);
                      }}
                      className="kac-cal-footbtn kac-cal-footbtn-primary"
                    >
                      {applyLabel}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={close}
                      className="kac-cal-footbtn kac-cal-footbtn-primary"
                    >
                      Done
                    </button>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export default CalendarRangeSelect;
