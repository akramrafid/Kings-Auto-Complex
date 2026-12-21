"use client";

import React, { useEffect, useState } from "react";
import { SHOP_INFO } from "@/lib/constants";

const SPLASH_EXTRUSION_LAYERS = [-1.6, -3.2, -4.8, -6.4, -8.0, -9.6, -11.2];
const EXIT_START_MS = 1600;
const UNMOUNT_MS = 2120;

export function LoginSplash() {
  const [phase, setPhase] = useState<"active" | "exiting" | "done">("active");

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const exitTimer = window.setTimeout(
      () => setPhase(reduced ? "done" : "exiting"),
      reduced ? 0 : EXIT_START_MS
    );
    const doneTimer = window.setTimeout(
      () => setPhase("done"),
      reduced ? 0 : UNMOUNT_MS
    );

    const dismissNow = () => {
      setPhase("exiting");
      window.setTimeout(() => setPhase("done"), 360);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        dismissNow();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      className={`kac-splash-overlay${phase === "exiting" ? " is-exiting" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={`Loading ${SHOP_INFO.name}`}
      onClick={() => {
        if (phase === "active") {
          setPhase("exiting");
          window.setTimeout(() => setPhase("done"), 360);
        }
      }}
    >
      {/* Warm forged-brass volumetric studio rim-light behind the 3D emblem */}
      <div className="kac-splash-aura" aria-hidden="true" />

      {/* Center 3D Sculpted Dealership Crest Stage */}
      <div className="kac-splash-center">
        <div className="kac-splash-3d-stage">
          <div className="kac-splash-3d-rig">
            {/* 7 stacked metallic Z-extrusion layers for true physical badge thickness */}
            {SPLASH_EXTRUSION_LAYERS.map((z, idx) => (
              <div
                key={z}
                aria-hidden="true"
                className="kac-splash-3d-slice"
                style={{
                  transform: `translateZ(${z}px)`,
                  opacity: Math.max(0.24, 0.84 - idx * 0.09),
                }}
              />
            ))}

            {/* Front brushed gold & chrome dealership emblem */}
            <div className="kac-splash-3d-face">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo-emblem.png"
                alt={SHOP_INFO.name}
                className="w-full h-full object-contain block"
                draggable={false}
              />
              {/* Alpha-masked molten-gold specular flash sweeping across the emblem */}
              <div className="kac-splash-3d-sheen" aria-hidden="true" />
            </div>
          </div>

          {/* Grounded studio contact shadow */}
          <div className="kac-splash-3d-shadow" aria-hidden="true" />
        </div>

        {/* Precision brass calibration rule */}
        <div className="kac-splash-rule" aria-hidden="true" />

        {/* Clipped editorial typography reveal */}
        <div className="kac-splash-wordmark-clip">
          <div className="kac-splash-wordmark">
            <span className="text-[13px] sm:text-sm font-semibold uppercase tracking-[0.28em] text-[#F5F4F0]">
              {SHOP_INFO.name}
            </span>
            <span className="mt-1 block text-xs font-medium tracking-[0.06em] text-[#F0BE28]">
              {SHOP_INFO.banglaName}
            </span>
          </div>
        </div>

        {/* Precision loading filament */}
        <div className="kac-splash-progress-track" aria-hidden="true">
          <div className="kac-splash-progress-bar" />
        </div>

        <p className="kac-splash-meta">CHATTOGRAM · WORKSHOP LEDGER</p>
      </div>
    </div>
  );
}
