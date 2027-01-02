import React from "react";
import { minPasswordLength, requirePageSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getDatabaseSummary } from "@/server/backup";
import { PageHeader } from "@/components/ui/page-header";
import { ChangePasswordForm } from "./account-form";
import { DatabaseSyncCard } from "./database-sync-card";

export const metadata = { title: "Account Security" };

export default async function AccountPage() {
  const session = await requirePageSession();
  const db = await getDb();
  const dbSummary = await getDatabaseSummary(db);

  return (
    <div>
      <PageHeader
        title="Account & Security"
        subtitle={`Signed in as ${session.displayName} (@${session.username}). Replaces legacy Django admin password management.`}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 kac-sheet p-6">
          <h2 className="text-base font-bold mb-4">Change Password</h2>
          {session.readOnly ? (
            <p className="text-sm leading-relaxed" style={{ color: "var(--fg-secondary)" }}>
              Password changes are locked in mobile View-Only mode. Sign in from the shop PC to
              update your password.
            </p>
          ) : (
            <ChangePasswordForm minLength={minPasswordLength()} />
          )}
        </section>

        <section className="lg:col-span-6 kac-sheet p-6 space-y-4">
          <h2 className="text-base font-bold">Session &amp; Security Policy</h2>
          <dl className="divide-y text-sm" style={{ borderColor: "var(--border-subtle)" }}>
            <div className="py-2.5 flex justify-between gap-4">
              <dt style={{ color: "var(--fg-muted)" }}>Account Username</dt>
              <dd className="font-mono font-semibold">@{session.username}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt style={{ color: "var(--fg-muted)" }}>Device Access</dt>
              <dd className="font-semibold">
                {session.allowMobileWrite
                  ? "Full Access (Phone, Tablet & PC)"
                  : "PC Write · Mobile View-Only"}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt style={{ color: "var(--fg-muted)" }}>Session Isolation</dt>
              <dd className="font-medium">Per-browser HttpOnly cookie</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt style={{ color: "var(--fg-muted)" }}>Password Hashing</dt>
              <dd className="font-mono text-xs">scrypt + 16-byte salt</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt style={{ color: "var(--fg-muted)" }}>CLI Password Reset</dt>
              <dd className="font-mono text-xs">npm run owner:create</dd>
            </div>
          </dl>
        </section>

        <DatabaseSyncCard initialSummary={dbSummary} readOnly={session.readOnly} />
      </div>
    </div>
  );
}
