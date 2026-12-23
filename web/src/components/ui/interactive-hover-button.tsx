import React from "react";
import Link from "next/link";
import { ArrowRight } from "@/components/ui/icons";

type Tone = "obsidian-gold" | "surface";

interface SharedProps {
  text?: string;
  tone?: Tone;
  className?: string;
}

type InteractiveHoverButtonAsButton = SharedProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    href?: undefined;
  };

type InteractiveHoverButtonAsLink = SharedProps &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "children"> & {
    href: string;
    prefetch?: boolean;
  };

export type InteractiveHoverButtonProps =
  | InteractiveHoverButtonAsButton
  | InteractiveHoverButtonAsLink;

function cx(...parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(" ");
}

/**
 * Kings Auto Complex brand-aligned Interactive Hover Button (inspired by @dillionverma / 21st.dev).
 * Uses the unified offline Phosphor ArrowRight icon and forged-brass / obsidian palette.
 */
export function InteractiveHoverButton(props: InteractiveHoverButtonProps) {
  const { text = "Button", tone = "obsidian-gold", className } = props;

  const shellClasses = cx(
    "group relative inline-flex items-center justify-center cursor-pointer overflow-hidden rounded-full border px-4 py-1.5 text-xs font-semibold tracking-[-0.005em] whitespace-nowrap transition-[border-color,box-shadow] duration-300",
    tone === "obsidian-gold"
      ? "border-[#F0BE28]/35 bg-[#F0BE28]/[0.08] text-[#F7D259] hover:border-[#F0BE28] hover:shadow-[0_0_0_1px_rgba(240,190,40,0.4),0_6px_18px_-6px_rgba(240,190,40,0.45)] focus-visible:border-[#F0BE28]"
      : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:border-[var(--gold-fill)]",
    className
  );

  const inner = (
    <>
      <span
        aria-hidden="true"
        className={cx(
          "pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-2 w-2 rounded-full transition-all duration-300 ease-out",
          "group-hover:left-0 group-hover:top-0 group-hover:translate-y-0 group-hover:h-full group-hover:w-full group-hover:scale-150",
          "group-focus-visible:left-0 group-focus-visible:top-0 group-focus-visible:translate-y-0 group-focus-visible:h-full group-focus-visible:w-full group-focus-visible:scale-150",
          "bg-[#F0BE28]"
        )}
      />
      <span className="relative z-10 inline-flex items-center pl-4 transition-all duration-300 ease-out group-hover:translate-x-10 group-hover:opacity-0 group-focus-visible:translate-x-10 group-focus-visible:opacity-0">
        {text}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-1.5 text-[#111214] translate-x-10 opacity-0 transition-all duration-300 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
      >
        <span>{text}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
      </span>
    </>
  );

  if (typeof props.href === "string") {
    const { href, prefetch = false, text: _t, tone: _tone, className: _c, ...anchorProps } = props;
    void _t;
    void _tone;
    void _c;
    return (
      <Link href={href} prefetch={prefetch} className={shellClasses} {...anchorProps}>
        {inner}
      </Link>
    );
  }

  const { text: _t, tone: _tone, className: _c, type = "button", ...buttonProps } = props;
  void _t;
  void _tone;
  void _c;
  return (
    <button type={type} className={shellClasses} {...buttonProps}>
      {inner}
    </button>
  );
}
