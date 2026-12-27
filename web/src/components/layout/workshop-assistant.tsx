"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChatDots,
  PaperPlane,
  RotateCcw,
  X,
} from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatTaka } from "@/lib/money";
import type { AssistantMetric, AssistantReply } from "@/server/assistant";

interface ChatTurn {
  id: number;
  role: "user" | "assistant";
  text?: string;
  reply?: AssistantReply;
}

const STARTER_CHIPS = [
  "Today's summary",
  "This month profit",
  "Pending dues",
  "bKash & Nagad today",
  "Zero-stock parts",
  "Salary status",
];

const INITIAL_TURN: ChatTurn = {
  id: 1,
  role: "assistant",
  reply: {
    intent: "welcome",
    title: "How can I help on the counter?",
    message:
      "Ask in English or Banglish about today's profit, customer dues (baki), any Memo # or mobile number, stock quantities, payroll, or how to use any screen.",
    followUps: STARTER_CHIPS,
  },
};

function splitHeroMetric(metrics: AssistantMetric[]): {
  hero: AssistantMetric | null;
  rest: AssistantMetric[];
} {
  if (metrics.length <= 2) return { hero: null, rest: metrics };
  // Promote the primary financial outcome (Net Profit / Receivable / Total / Paid) when odd count or highlighted
  const heroIdx = metrics.findIndex((m) =>
    /(net profit|net|total receivable|amount paid|12-mo net|remaining)/i.test(m.label)
  );
  if (heroIdx !== -1 && (metrics.length % 2 === 1 || metrics.length >= 4)) {
    const hero = metrics[heroIdx]!;
    return { hero, rest: metrics.filter((_, i) => i !== heroIdx) };
  }
  if (metrics.length % 2 === 1) {
    return { hero: metrics[metrics.length - 1]!, rest: metrics.slice(0, -1) };
  }
  return { hero: null, rest: metrics };
}

function toneColor(tone?: AssistantMetric["tone"]): string {
  if (tone === "gold") return "var(--gold-text)";
  if (tone === "positive") return "var(--status-cash-fg)";
  if (tone === "danger") return "var(--status-unpaid-fg)";
  return "var(--fg-primary)";
}

export function WorkshopAssistant() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([INITIAL_TURN]);
  const nextIdRef = useRef(2);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeAssistant = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAssistant(true);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, closeAssistant]);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, loading, open]);

  const ask = useCallback(
    async (raw: string) => {
      const query = raw.trim();
      if (!query || loading) return;

      const userId = nextIdRef.current++;
      setTurns((prev) => [...prev, { id: userId, role: "user", text: query }]);
      setInput("");
      setLoading(true);

      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        });

        if (!res.ok) {
          throw new Error(
            res.status === 401
              ? "Session expired — please sign in again."
              : "Could not load answer."
          );
        }

        const reply = (await res.json()) as AssistantReply;
        setTurns((prev) => [
          ...prev,
          { id: nextIdRef.current++, role: "assistant", reply },
        ]);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Could not reach workshop assistant.";
        setTurns((prev) => [
          ...prev,
          {
            id: nextIdRef.current++,
            role: "assistant",
            reply: {
              intent: "error",
              title: "Could Not Check Ledger",
              message: msg,
              followUps: ["Today's summary", "Pending dues"],
            },
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [loading]
  );

  const navigate = (href: string) => {
    closeAssistant(false);
    router.push(href);
  };

  const resetChat = () => {
    setTurns([INITIAL_TURN]);
    setInput("");
    inputRef.current?.focus();
  };

  const hasConversation = turns.length > 1;

  return (
    <div className="no-print relative">
      {/* Header Assistant Trigger Pill */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? closeAssistant(true) : setOpen(true))}
        aria-label={open ? "Close Workshop Assistant" : "Open Workshop Assistant"}
        aria-expanded={open}
        aria-controls="kac-assistant-drawer"
        title="Workshop Assistant"
        className="kac-assistant-trigger"
        data-open={open ? "true" : undefined}
      >
        <span className="kac-assistant-fab-dot" aria-hidden="true">
          <ChatDots className="h-3.5 w-3.5" />
        </span>
        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold tracking-[-0.01em]">
          <span>Assistant</span>
          <span
            className="h-1.5 w-1.5 rounded-full bg-[#34d399]"
            aria-hidden="true"
          />
        </span>
      </button>

      {/* Modern Floating Concierge Drawer (portaled to body) */}
      {open
        ? createPortal(
            <section
              id="kac-assistant-drawer"
              role="dialog"
              aria-label="Kings Auto Workshop Assistant"
              className="kac-assistant-panel no-print"
            >
              {/* Clean Modern Minimal Header */}
              <header className="kac-assistant-header">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="kac-assistant-crest" aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/images/logo-emblem.png"
                      alt=""
                      className="h-5 w-auto object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[13.5px] font-bold tracking-[-0.02em] leading-none truncate"
                        style={{ color: "var(--fg-primary)" }}
                      >
                        Kings Auto Assistant
                      </span>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--status-cash-bg)",
                          color: "var(--status-cash-fg)",
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: "var(--status-cash-fg)" }}
                          aria-hidden="true"
                        />
                        Live
                      </span>
                    </div>
                    <div
                      className="text-[11px] leading-tight mt-1 truncate"
                      style={{ color: "var(--fg-muted)" }}
                    >
                      Instant ledger lookup · Zero-AI exact math
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {hasConversation ? (
                    <button
                      type="button"
                      onClick={resetChat}
                      aria-label="Reset conversation"
                      title="New conversation"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-subtle)]"
                      style={{ color: "var(--fg-muted)" }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => closeAssistant(true)}
                    aria-label="Close Workshop Assistant"
                    title="Close (Esc)"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-subtle)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </header>

              {/* Clean Airy Conversation Stream */}
              <div
                ref={scrollRef}
                role="log"
                aria-live="polite"
                aria-relevant="additions text"
                className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-4"
                style={{ backgroundColor: "var(--bg-surface)" }}
              >
                {turns.map((turn, idx) => {
                  const isLatest = idx === turns.length - 1;

                  if (turn.role === "user") {
                    return (
                      <div key={turn.id} className="kac-assistant-msg flex justify-end">
                        <div className="kac-assistant-user-pill">{turn.text}</div>
                      </div>
                    );
                  }

                  const r = turn.reply;
                  if (!r) return null;

                  const { hero, rest } = r.metrics
                    ? splitHeroMetric(r.metrics)
                    : { hero: null, rest: [] };

                  return (
                    <div key={turn.id} className="kac-assistant-msg space-y-2.5">
                      {/* Editorial Response Block (zero nested card clutter) */}
                      <div className="space-y-3">
                        <div>
                          <div
                            className="text-[14px] font-bold tracking-[-0.02em] leading-snug"
                            style={{ color: "var(--fg-primary)" }}
                          >
                            {r.title}
                          </div>
                          <p
                            className="mt-1 text-[12.5px] leading-relaxed"
                            style={{ color: "var(--fg-secondary)" }}
                          >
                            {r.message}
                          </p>
                        </div>

                        {/* Unified Hairline Telemetry Ledger (zero orphan boxes!) */}
                        {hero || rest.length > 0 ? (
                          <div className="kac-assistant-ledger">
                            {hero ? (
                              <div className="kac-assistant-hero-stat">
                                <span className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#A29F96]">
                                  {hero.label}
                                </span>
                                <span
                                  className="num text-[22px] font-bold tracking-[-0.02em] leading-none mt-1"
                                  style={{
                                    color:
                                      hero.tone === "danger"
                                        ? "#FCA5A5"
                                        : hero.tone === "positive"
                                          ? "#6EE7B7"
                                          : "#F5CA4C",
                                  }}
                                >
                                  {hero.value}
                                </span>
                              </div>
                            ) : null}

                            {rest.length > 0 ? (
                              <div
                                className="grid grid-cols-2 gap-px"
                                style={{ backgroundColor: "var(--border-subtle)" }}
                              >
                                {rest.map((m, mIdx) => (
                                  <div
                                    key={m.label}
                                    className={`px-3 py-2.5 ${
                                      rest.length % 2 === 1 && mIdx === rest.length - 1
                                        ? "col-span-2"
                                        : ""
                                    }`}
                                    style={{ backgroundColor: "var(--bg-subtle)" }}
                                  >
                                    <div
                                      className="text-[10px] font-semibold uppercase tracking-[0.07em]"
                                      style={{ color: "var(--fg-muted)" }}
                                    >
                                      {m.label}
                                    </div>
                                    <div
                                      className="num text-[14px] font-bold mt-0.5 tracking-[-0.01em] truncate"
                                      style={{ color: toneColor(m.tone) }}
                                    >
                                      {m.value}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Payment Channel Mix with real Cash/bKash/Nagad/Card badges */}
                        {r.paymentMix ? (
                          <div className="kac-assistant-ledger divide-y">
                            {(
                              [
                                ["cash", "Cash", r.paymentMix.cash],
                                ["bkash", "bKash", r.paymentMix.bkash],
                                ["nagad", "Nagad", r.paymentMix.nagad],
                                ["card", "Card", r.paymentMix.card],
                                ...(r.paymentMix.account && Number(r.paymentMix.account) > 0
                                  ? ([["account", "Accounts Pay", r.paymentMix.account]] as const)
                                  : []),
                                ...(Number(r.paymentMix.methodNotRecorded) > 0
                                  ? ([["due", "Part paid", r.paymentMix.methodNotRecorded]] as const)
                                  : []),
                              ] as const
                            ).map(([key, label, amount]) => (
                              <div
                                key={key}
                                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                                style={{ borderColor: "var(--border-subtle)" }}
                              >
                                <StatusBadge status={key} label={label} />
                                <span className="num font-semibold">{formatTaka(amount)}</span>
                              </div>
                            ))}
                          </div>
                        ) : null}

                        {/* Clickable Record List */}
                        {r.items && r.items.length > 0 ? (
                          <ul className="kac-assistant-ledger divide-y">
                            {r.items.map((item, iIdx) => {
                              const content = (
                                <div className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-left">
                                  <div className="min-w-0 flex-1">
                                    <div
                                      className="text-[12.5px] font-semibold truncate"
                                      style={{ color: "var(--fg-primary)" }}
                                    >
                                      {item.title}
                                    </div>
                                    {item.subtitle ? (
                                      <div
                                        className="text-[11px] truncate mt-0.5"
                                        style={{ color: "var(--fg-muted)" }}
                                      >
                                        {item.subtitle}
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {item.badge ? <StatusBadge status={item.badge} /> : null}
                                    {item.value ? (
                                      <span
                                        className="num text-xs font-bold whitespace-nowrap"
                                        style={{ color: "var(--fg-primary)" }}
                                      >
                                        {item.value}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              );

                              return (
                                <li
                                  key={`${item.title}-${iIdx}`}
                                  style={{ borderColor: "var(--border-subtle)" }}
                                >
                                  {item.href ? (
                                    <button
                                      type="button"
                                      onClick={() => navigate(item.href!)}
                                      className="w-full hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                                    >
                                      {content}
                                    </button>
                                  ) : (
                                    content
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}

                        {/* Step-by-Step How-To Guide */}
                        {r.steps && r.steps.length > 0 ? (
                          <ol className="kac-assistant-ledger divide-y">
                            {r.steps.map((step, sIdx) => (
                              <li
                                key={sIdx}
                                className="flex items-start gap-2.5 px-3 py-2.5 text-xs leading-relaxed"
                                style={{
                                  color: "var(--fg-secondary)",
                                  borderColor: "var(--border-subtle)",
                                }}
                              >
                                <span className="kac-assistant-step-num">{sIdx + 1}</span>
                                <span>{step}</span>
                              </li>
                            ))}
                          </ol>
                        ) : null}

                        {/* Sleek Action Buttons */}
                        {r.actions && r.actions.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {r.actions.map((act, aIdx) => (
                              <button
                                key={act.href + act.label}
                                type="button"
                                onClick={() => navigate(act.href)}
                                className={`group kac-btn kac-btn-sm ${
                                  aIdx === 0 ? "kac-btn-dark" : "kac-btn-secondary"
                                }`}
                              >
                                <span>{act.label}</span>
                                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      {/* Subtle Follow-Up Suggestion Chips */}
                      {isLatest && r.followUps && r.followUps.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {r.followUps.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              disabled={loading}
                              onClick={() => ask(chip)}
                              className="kac-assistant-chip"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                {loading ? (
                  <div className="flex items-center gap-2 text-xs py-1" style={{ color: "var(--fg-muted)" }}>
                    <span className="h-2 w-2 rounded-full bg-[#F0BE28] animate-pulse" aria-hidden="true" />
                    <span>Reading live workshop ledger...</span>
                  </div>
                ) : null}
              </div>

              {/* Unified Modern Capsule Composer */}
              <div
                className="px-3.5 py-3 border-t shrink-0"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void ask(input);
                  }}
                  className="kac-assistant-composer"
                >
                  <label htmlFor="kac-assistant-input" className="sr-only">
                    Ask Workshop Assistant
                  </label>
                  <input
                    ref={inputRef}
                    id="kac-assistant-input"
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder='Ask "baki koto", "memo 1431", "Nov profit"...'
                    className="flex-1 min-w-0 bg-transparent text-base sm:text-[13px] outline-none placeholder:text-[var(--fg-muted)]"
                    style={{ color: "var(--fg-primary)" }}
                    autoComplete="off"
                    maxLength={300}
                  />
                  <button
                    type="submit"
                    disabled={loading || !input.trim()}
                    aria-label="Send question"
                    className="kac-assistant-send"
                  >
                    <PaperPlane className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            </section>,
            document.body
          )
        : null}
    </div>
  );
}
