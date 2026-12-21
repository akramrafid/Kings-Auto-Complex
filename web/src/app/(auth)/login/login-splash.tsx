"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { SHOP_INFO } from "@/lib/constants";

/* 11 tight CNC-milled Z-extrusion micro-slices for seamless solid metal thickness */
const CNC_EXTRUSION_LAYERS = [
  -0.75, -1.5, -2.25, -3.0, -3.75, -4.5, -5.25, -6.0, -6.75, -7.5, -8.25,
];

const EXIT_START_MS = 2050;
const EXIT_DURATION_MS = 760;

export function LoginSplash() {
  const [phase, setPhase] = useState<"active" | "exiting" | "done">("active");
  const exitingRef = useRef(false);
  const doneTimerRef = useRef<number | null>(null);

  const triggerExit = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setPhase("exiting");
    doneTimerRef.current = window.setTimeout(() => setPhase("done"), EXIT_DURATION_MS);
  }, []);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      const immediate = window.setTimeout(() => setPhase("done"), 0);
      return () => window.clearTimeout(immediate);
    }

    const autoTimer = window.setTimeout(triggerExit, EXIT_START_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        triggerExit();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(autoTimer);
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [triggerExit]);

  if (phase === "done") return null;

  const isExiting = phase === "exiting";

  return (
    <div
      className={`kac-cine-splash${isExiting ? " is-exiting" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={`Welcome to ${SHOP_INFO.name}`}
      onClick={triggerExit}
    >
      {/* Widescreen split-shutter obsidian curtains revealing the live showroom login */}
      <div className="kac-cine-curtain kac-cine-curtain-top" aria-hidden="true">
        <div className="kac-cine-showroom-plate" />
      </div>
      <div className="kac-cine-curtain kac-cine-curtain-bottom" aria-hidden="true">
        <div className="kac-cine-showroom-plate" />
      </div>

      {/* Subtle overhead diagonal showroom spotlight sweep */}
      <div className="kac-cine-light-sweep" aria-hidden="true" />

      {/* Center cinematic stage */}
      <div className="kac-cine-stage">
        {/* Whisper-thin Zeiss anamorphic horizontal lens flare filament */}
        <div className="kac-cine-flare" aria-hidden="true" />

        {/* 3D Sculpted Metallic Crest */}
        <div className="kac-cine-3d-viewport">
          <div className="kac-cine-3d-rig">
            {CNC_EXTRUSION_LAYERS.map((z, idx) => (
              <div
                key={z}
                aria-hidden="true"
                className="kac-cine-3d-slice"
                style={{
                  transform: `translateZ(${z}px)`,
                  opacity: Math.max(0.22, 0.9 - idx * 0.065),
                }}
              />
            ))}

            <div className="kac-cine-3d-face">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo-emblem.png"
                alt={SHOP_INFO.name}
                className="w-full h-full object-contain block"
                draggable={false}
              />
              {/* Alpha-masked liquid champagne-gold specular blade sweep */}
              <div className="kac-cine-3d-sheen" aria-hidden="true" />
            </div>
          </div>

          <div className="kac-cine-3d-shadow" aria-hidden="true" />
        </div>

        {/* Restrained single-line heritage signature (masked rise, zero redundancy) */}
        <div className="kac-cine-sig-mask">
          <div className="kac-cine-sig">
            <span className="text-[13px] sm:text-[14px] font-medium tracking-[0.06em] text-[#EBD69C]">
              {SHOP_INFO.banglaName}
            </span>
            <span className="h-3 w-px bg-white/20" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.28em] text-white/65">
              Chattogram
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
