"use client";

import React, { useState } from "react";

interface LoginLogo3DProps {
  alt: string;
}

const EXTRUSION_DEPTHS = [-1.4, -2.8, -4.2, -5.6];

export function LoginLogo3D({ alt }: LoginLogo3DProps) {
  const [tilt, setTilt] = useState<{ rx: number; ry: number; active: boolean }>({
    rx: 0,
    ry: 0,
    active: false,
  });

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2; // -1..1
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2; // -1..1
    setTilt({
      rx: Number((-ny * 15).toFixed(2)),
      ry: Number((nx * 22).toFixed(2)),
      active: true,
    });
  }

  function handlePointerLeave() {
    setTilt({ rx: 0, ry: 0, active: false });
  }

  return (
    <div
      className="kac-emblem-3d-stage mx-auto mb-6 lg:mb-7 select-none"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div
        className={`kac-emblem-3d-rig${tilt.active ? " is-hovered" : ""}`}
        style={
          tilt.active
            ? {
                transform: `translateY(-4px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }
            : undefined
        }
      >
        {/* Physical 3D metallic edge extrusion slices behind the crest */}
        {EXTRUSION_DEPTHS.map((z, idx) => (
          <div
            key={z}
            aria-hidden="true"
            className="kac-emblem-3d-slice"
            style={{
              transform: `translateZ(${z}px)`,
              opacity: 0.72 - idx * 0.12,
            }}
          />
        ))}

        {/* Front crisp transparent emblem (swaps light/dark via CSS without hydration flash) */}
        <div className="kac-emblem-3d-face">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo-emblem-light.png"
            alt={alt}
            className="kac-emblem-img-light w-full h-full object-contain"
            draggable={false}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo-emblem.png"
            alt={alt}
            className="kac-emblem-img-dark w-full h-full object-contain"
            draggable={false}
          />
          {/* Alpha-masked specular light sweep strictly across the metallic emblem silhouette */}
          <div className="kac-emblem-3d-sheen" aria-hidden="true" />
        </div>
      </div>

      {/* Grounded ambient contact shadow breathing with the 3D float */}
      <div
        className={`kac-emblem-3d-shadow${tilt.active ? " is-hovered" : ""}`}
        aria-hidden="true"
      />
    </div>
  );
}
