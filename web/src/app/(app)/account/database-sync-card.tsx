"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
} from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { formatDateDisplay } from "@/lib/dates";
import type { DatabaseSummary } from "@/server/backup";

const MODE_META: Record<
  DatabaseSummary["mode"],
  { badge: string; tone: "hybrid" | "cloud" | "local"; description: string }
> = {
  "turso-replica": {
    badge: "Turso Cloud + Local Replica",
    tone: "hybrid",
    description:
      "Running both databases together: reads happen instantly from this PC's local SQLite replica while every write syncs live to Turso Cloud for Vercel and phones.",
  },
  turso: {
    badge: "Turso Cloud (Online)",
    tone: "cloud",
    description:
      "Connected directly to Turso Cloud. Download a verified .sqlite3 snapshot anytime to keep an offline copy on your PC or USB drive.",
  },
  local: {
    badge: "Local SQLite (Offline PC)",
    tone: "local",
    description:
      "Reading and writing directly to this PC's local SQLite file without cloud sync.",
  },
};

export function DatabaseSyncCard({
  initialSummary,
  readOnly,
}: {
  initialSummary: DatabaseSummary;
  readOnly: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [summary, setSummary] = useState<DatabaseSummary>(initialSummary);
  const [syncing, setSyncing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);

  const meta = MODE_META[summary.mode];

  const handleSyncNow = async () => {
    if (syncing || !summary.canSyncNow) return;
    setSyncing(true);
    try {
      const resp = await fetch("/api/backup/sync", { method: "POST" });
      const data = (await resp.json().catch(() => null)) as
        | { ok: true; syncedAt: string; summary: DatabaseSummary }
        | { ok: false; error?: string }
        | null;
      if (!resp.ok || !data || !data.ok) {
        toast((data && !data.ok && data.error) || "Could not sync with Turso Cloud.", "error");
        return;
      }
      setSummary(data.summary);
      setLastSyncedLabel(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Dhaka",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }).format(new Date(data.syncedAt))
      );
      toast("Local SQLite replica synced with Turso Cloud.", "success");
      router.refresh();
    } catch {
      toast("Could not reach server to sync replica.", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (downloading || readOnly) return;
    setDownloading(true);
    try {
      const resp = await fetch("/api/backup/download", { method: "GET" });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => null)) as { error?: string } | null;
        toast(err?.error || "Could not generate database backup.", "error");
        return;
      }
      const blob = await resp.blob();
      const cd = resp.headers.get("content-disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(cd);
      const filename = match?.[1] || "kings-auto-backup.sqlite3";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast(`Downloaded verified SQLite backup (${filename}).`, "success");
    } catch {
      toast("Could not download database backup. Check connection.", "error");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section className="lg:col-span-12 kac-sheet overflow-hidden">
      <div
        className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold">Database &amp; Local Copy</h2>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
              style={
                meta.tone === "hybrid"
                  ? {
                      backgroundColor: "var(--success-soft)",
                      borderColor: "color-mix(in srgb, var(--success-fg) 30%, transparent)",
                      color: "var(--success-fg)",
                    }
                  : meta.tone === "cloud"
                    ? {
                        backgroundColor: "var(--gold-soft)",
                        borderColor: "color-mix(in srgb, var(--gold-text) 30%, transparent)",
                        color: "var(--gold-text)",
                      }
                    : {
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--fg-secondary)",
                      }
              }
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {meta.badge}
            </span>
          </div>
          <p className="mt-1 text-xs max-w-[78ch]" style={{ color: "var(--fg-muted)" }}>
            {meta.description}
          </p>
        </div>

        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {summary.canSyncNow ? (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncNow()}
                className="kac-btn kac-btn-secondary kac-btn-sm"
              >
                <RotateCcw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {syncing ? "Syncing..." : "Sync with Turso Now"}
              </button>
            ) : null}
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadBackup()}
              className="kac-btn kac-btn-primary kac-btn-sm"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {downloading ? "Preparing Backup..." : "Download Local Backup (.sqlite3)"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="p-6">
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div
            className="rounded-xl border px-4 py-3"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <dt
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Stored Memos
            </dt>
            <dd className="mt-1 text-lg font-bold num">{summary.memoCount.toLocaleString()}</dd>
            <dd className="text-xs num" style={{ color: "var(--fg-muted)" }}>
              {summary.saleCount.toLocaleString()} car sale entries
            </dd>
          </div>

          <div
            className="rounded-xl border px-4 py-3"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <dt
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Latest Sale Date
            </dt>
            <dd className="mt-1 text-lg font-bold num">
              {summary.latestSaleDate ? formatDateDisplay(summary.latestSaleDate) : "—"}
            </dd>
            <dd className="text-xs" style={{ color: "var(--fg-muted)" }}>
              {lastSyncedLabel ? `Synced at ${lastSyncedLabel}` : "Live verified ledger"}
            </dd>
          </div>

          <div
            className="rounded-xl border px-4 py-3"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <dt
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Local SQLite File
            </dt>
            <dd className="mt-1 font-mono text-sm font-semibold truncate">
              {summary.localFile ?? "Cloud only (use Download Backup)"}
            </dd>
            <dd className="text-xs" style={{ color: "var(--fg-muted)" }}>
              {summary.mode === "turso-replica"
                ? `Auto-syncs every ${summary.syncIntervalSec ?? 15}s`
                : summary.mode === "turso"
                  ? "Vercel cloud runtime"
                  : "Standalone PC file"}
            </dd>
          </div>

          <div
            className="rounded-xl border px-4 py-3"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <dt
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Integrity &amp; CLI Backup
            </dt>
            <dd className="mt-1 font-mono text-xs font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--gold-text)" }} />
              npm run db:backup
            </dd>
            <dd className="text-xs mt-1" style={{ color: "var(--fg-muted)" }}>
              Saves a PRAGMA-checked `.sqlite3` copy into `backups/`
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
