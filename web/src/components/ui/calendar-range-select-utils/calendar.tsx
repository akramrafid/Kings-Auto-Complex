"use client";

import React, { useEffect, useRef } from "react";
import { DayPicker, type DayButtonProps, type DayPickerProps } from "react-day-picker";
import { ChevronDown, ChevronLeft, ChevronRight } from "@/components/ui/icons";

function cx(...parts: Array<string | undefined | false | null>): string {
  return parts.filter(Boolean).join(" ");
}

function CalendarDayButton({
  className,
  day,
  modifiers,
  ...props
}: DayButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (modifiers.focused) {
      ref.current?.focus();
    }
  }, [modifiers.focused]);

  const isSelectedSingle = Boolean(
    modifiers.selected &&
      !modifiers.range_start &&
      !modifiers.range_end &&
      !modifiers.range_middle
  );

  return (
    <button
      ref={ref}
      type="button"
      data-day={day.date.toISOString().slice(0, 10)}
      data-selected-single={isSelectedSingle || undefined}
      data-range-start={modifiers.range_start || undefined}
      data-range-end={modifiers.range_end || undefined}
      data-range-middle={modifiers.range_middle || undefined}
      data-today={modifiers.today || undefined}
      data-outside={modifiers.outside || undefined}
      data-focused={modifiers.focused || undefined}
      className={cx("kac-cal-daybtn", className)}
      {...props}
    />
  );
}

export type CalendarProps = DayPickerProps;

const DEFAULT_START_MONTH = new Date(2020, 0);
const DEFAULT_END_MONTH = new Date(2032, 11);

/**
 * Brand-aligned Kings Auto Complex Calendar built on react-day-picker.
 * Styled to match the @shadcnspace Range Select Calendar architecture with
 * forged-brass & obsidian tokens and unified offline Phosphor chevrons.
 */
export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "dropdown",
  startMonth = DEFAULT_START_MONTH,
  endMonth = DEFAULT_END_MONTH,
  components,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      captionLayout={captionLayout}
      startMonth={startMonth}
      endMonth={endMonth}
      className={cx("kac-cal-root", className)}
      classNames={{
        root: cx("kac-cal-root", classNames?.root),
        months: cx("kac-cal-months", classNames?.months),
        month: cx("kac-cal-month", classNames?.month),
        month_caption: cx("kac-cal-caption", classNames?.month_caption),
        caption_label: cx("kac-cal-caption-label", classNames?.caption_label),
        dropdowns: cx("kac-cal-dropdowns", classNames?.dropdowns),
        dropdown_root: cx("kac-cal-dropdown-root", classNames?.dropdown_root),
        dropdown: cx("kac-cal-dropdown", classNames?.dropdown),
        months_dropdown: cx("kac-cal-select", classNames?.months_dropdown),
        years_dropdown: cx("kac-cal-select", classNames?.years_dropdown),
        nav: cx("kac-cal-nav", classNames?.nav),
        button_previous: cx("kac-cal-navbtn", classNames?.button_previous),
        button_next: cx("kac-cal-navbtn", classNames?.button_next),
        month_grid: cx("kac-cal-grid", classNames?.month_grid),
        weekdays: cx("kac-cal-weekdays", classNames?.weekdays),
        weekday: cx("kac-cal-weekday", classNames?.weekday),
        weeks: cx("kac-cal-weeks", classNames?.weeks),
        week: cx("kac-cal-week", classNames?.week),
        day: cx("kac-cal-day", classNames?.day),
        day_button: cx("kac-cal-daybtn", classNames?.day_button),
        selected: cx("kac-cal-selected", classNames?.selected),
        range_start: cx("kac-cal-range-start", classNames?.range_start),
        range_middle: cx("kac-cal-range-middle", classNames?.range_middle),
        range_end: cx("kac-cal-range-end", classNames?.range_end),
        today: cx("kac-cal-today", classNames?.today),
        outside: cx("kac-cal-outside", classNames?.outside),
        disabled: cx("kac-cal-disabled", classNames?.disabled),
        hidden: cx("invisible", classNames?.hidden),
      }}
      components={{
        Chevron: ({ orientation, className: iconClass }) => {
          if (orientation === "left") {
            return <ChevronLeft className={cx("h-3.5 w-3.5", iconClass)} aria-hidden="true" />;
          }
          if (orientation === "right") {
            return <ChevronRight className={cx("h-3.5 w-3.5", iconClass)} aria-hidden="true" />;
          }
          return <ChevronDown className={cx("h-3 w-3", iconClass)} aria-hidden="true" />;
        },
        DayButton: CalendarDayButton,
        ...components,
      }}
      {...props}
    />
  );
}
