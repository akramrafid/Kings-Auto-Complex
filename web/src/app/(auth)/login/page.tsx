import React from "react";
import { redirect } from "next/navigation";
import { getSession, hasAnyOwnerAccount } from "@/lib/auth";
import { SHOP_INFO } from "@/lib/constants";
import { getDb } from "@/lib/db";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getSession();
  if (session) {
    redirect("/");
  }

  const params = await searchParams;
  const db = await getDb();
  const hasOwner = await hasAnyOwnerAccount(db);

  return (
    <main className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      {/* Left obsidian atelier cover plate — single authoritative brand banner, zero duplicate marks */}
      <section
        className="lg:col-span-7 flex flex-col justify-between p-8 lg:p-14 border-b lg:border-b-0 lg:border-r"
        style={{ backgroundColor: "#111214", color: "#F5F4F0", borderColor: "#262629" }}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#262629] text-xs">
          <span className="font-mono uppercase tracking-[0.12em] text-[#9E9B93]">
            Chattogram Service Complex
          </span>
          <span className="font-semibold text-[#F0BE28]">{SHOP_INFO.banglaName}</span>
        </div>

        <div className="my-12 lg:my-0 max-w-xl">
          {/* Single authoritative dealership banner seamlessly set on obsidian */}
          <div className="bg-[#111214] mb-8">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/sign.jpg"
              alt={`${SHOP_INFO.name} (${SHOP_INFO.banglaName})`}
              className="w-full h-auto object-contain block"
            />
          </div>
          <h1 className="text-3xl lg:text-[2.6rem] font-bold tracking-tight leading-[1.08] text-balance">
            Workshop Operations &amp; Counter Ledger
          </h1>
          <p className="mt-4 text-sm lg:text-base leading-relaxed text-[#B6B4AC] max-w-lg">
            Multi-vehicle sale memos, customer dues, workshop job cards, A4 estimates, 15th–14th
            payroll reconciliation, parts stock, and profit statements — running offline at counter
            speed.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#262629] text-xs text-[#9E9B93]">
          <span>{SHOP_INFO.address}</span>
          <span className="font-mono">Asia/Dhaka · BDT (৳)</span>
        </div>
      </section>

      {/* Right flush alabaster folio sign-in panel (no floating rounded SaaS card) */}
      <section
        className="lg:col-span-5 flex items-center justify-center p-8 sm:p-12 lg:p-16"
        style={{ backgroundColor: "var(--bg-surface)" }}
      >
        <div className="w-full max-w-sm">
          <div className="pb-5 mb-6 border-b" style={{ borderColor: "var(--border-subtle)" }}>
            <h2 className="text-2xl font-bold tracking-tight">Sign in</h2>
            <p className="mt-1 text-sm" style={{ color: "var(--fg-secondary)" }}>
              Enter your Kings Auto Complex username and password.
            </p>
          </div>

          <LoginForm nextPath={params.next} />

          <div
            className="mt-8 pt-4 border-t text-xs leading-relaxed"
            style={{ borderColor: "var(--border-subtle)", color: "var(--fg-muted)" }}
          >
            {hasOwner ? "Forgot the password?" : "No login has been created yet."} In the{" "}
            <code className="font-mono font-semibold">web</code> folder, run{" "}
            <code className="font-mono font-semibold">npm run owner:create</code>.
          </div>
        </div>
      </section>
    </main>
  );
}
