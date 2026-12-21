import React from "react";
import { redirect } from "next/navigation";
import { getSession, hasAnyOwnerAccount } from "@/lib/auth";
import { SHOP_INFO } from "@/lib/constants";
import { getDb } from "@/lib/db";
import { LoginForm } from "./login-form";
import { LoginLogo3D } from "./login-logo-3d";
import { LoginSplash } from "./login-splash";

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
    <main className="relative min-h-screen w-full flex items-center justify-center p-4 sm:p-6 lg:p-10 overflow-hidden bg-[#0B0B0D]">
      {/* Luxury 3D metallic crest splash intro before revealing the login screen */}
      <LoginSplash />
      {/* Layer 0: Base full-bleed dark workshop fill for far-left & mobile edges */}
      <div className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/workshop-exterior.jpg"
          alt=""
          className="h-full w-full object-cover object-center scale-110 blur-2xl opacity-55"
        />
      </div>

      {/* Layer 1 (desktop): 1:1 pixel-aligned continuous photograph extending seamlessly beyond the white right frame */}
      <div
        className="kac-login-backdrop-photo pointer-events-none select-none fixed inset-0 z-[1] hidden lg:block"
        aria-hidden="true"
      />

      {/* Layer 2: Subtle outer frost & dark cinema rim ONLY outside the floating card */}
      <div
        className="pointer-events-none select-none fixed inset-0 z-[2] backdrop-blur-[4px]"
        style={{
          background:
            "linear-gradient(125deg, rgba(14, 9, 9, 0.48) 0%, rgba(10, 11, 14, 0.24) 55%, rgba(16, 10, 9, 0.40) 100%)",
        }}
        aria-hidden="true"
      />

      {/* Centered Split-Panel Card: solid white left + crisp white-framed continuous sharp photo window right */}
      <div className="kac-login-card relative z-10 w-full max-w-[1060px] grid grid-cols-1 lg:grid-cols-2 lg:min-h-[650px] overflow-hidden">
        {/* Right Photographic Window (top banner on mobile, pixel-aligned sharp window cutout on desktop) */}
        <section
          aria-label="Kings Auto Complex workshop showcase"
          className="order-1 lg:order-2 p-2 lg:py-2 lg:pr-2 lg:pl-0 flex"
        >
          <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] lg:aspect-auto lg:min-h-full rounded-[15px] overflow-hidden flex flex-col justify-end bg-[#0E0D0C]">
            {/* Mobile & tablet cropped image */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/workshop-exterior.jpg"
              alt={`${SHOP_INFO.name} exterior in Chattogram`}
              className="lg:hidden absolute inset-0 h-full w-full object-cover object-[52%_32%]"
            />

            {/* Desktop sharp continuous photo window (locked 1:1 to outer viewport backdrop) */}
            <div
              className="kac-login-window-photo hidden lg:block absolute inset-0"
              role="img"
              aria-label={`${SHOP_INFO.name} exterior in Chattogram`}
            />

            {/* Mobile/tablet bottom-only edge fade */}
            <div
              className="absolute inset-0 pointer-events-none lg:hidden"
              style={{
                background:
                  "linear-gradient(to top, rgba(10, 9, 9, 0.94) 0%, rgba(10, 9, 9, 0.50) 26%, rgba(10, 9, 9, 0.0) 48%)",
              }}
              aria-hidden="true"
            />

            {/* Desktop rich translucent dark-espresso vignette over the bottom third (photo stays full-height) */}
            <div
              className="hidden lg:block absolute inset-0 pointer-events-none"
              style={{
                background:
                  "linear-gradient(to top, rgba(14, 9, 8, 0.94) 0%, rgba(14, 9, 8, 0.78) 24%, rgba(12, 10, 10, 0.34) 44%, rgba(10, 10, 12, 0.04) 64%, rgba(10, 10, 12, 0.0) 100%)",
              }}
              aria-hidden="true"
            />

            <div className="relative z-10 px-4 pb-3.5 pt-8 sm:px-6 sm:pb-5 lg:px-8 lg:pb-8 lg:pt-10 text-white">
              <h2 className="text-base sm:text-xl lg:text-[2.25rem] font-semibold tracking-[-0.025em] leading-[1.12] text-balance">
                More Than Service.
                <span className="lg:hidden"> </span>
                <br className="hidden lg:block" />
                It&apos;s Precision.
              </h2>
              <p className="hidden lg:block mt-3 text-[12.5px] leading-[1.58] text-[#E6E3DD]/90 max-w-[40ch]">
                Counter memos, customer dues, workshop job cards, payroll, and daily profit
                statements for Kings Auto Complex, Chattogram.
              </p>
            </div>
          </div>
        </section>

        {/* Left Clean Minimalist Credentials Panel */}
        <section
          aria-label="Account sign in"
          className="order-2 lg:order-1 flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10 lg:px-14 lg:py-12"
        >
          <div className="w-full max-w-[310px] mx-auto my-auto">
            {/* Transparent 3D animated Kings Auto Complex crown-and-wrench emblem */}
            <LoginLogo3D alt={SHOP_INFO.name} />

            {/* Centered medium-weight heading & airy subtitle */}
            <div className="text-center mb-8">
              <h1 className="text-[1.8rem] sm:text-[2rem] font-medium tracking-[-0.025em] leading-tight">
                Welcome Back
              </h1>
              <p className="mt-1.5 text-[0.95rem] font-normal" style={{ color: "var(--fg-muted)" }}>
                Please enter your details
              </p>
            </div>

            <LoginForm nextPath={params.next} hasOwner={hasOwner} />
          </div>

          <p
            className="mt-8 text-center text-xs"
            style={{ color: "var(--fg-muted)" }}
          >
            {SHOP_INFO.name} · {SHOP_INFO.banglaName}
          </p>
        </section>
      </div>
    </main>
  );
}
