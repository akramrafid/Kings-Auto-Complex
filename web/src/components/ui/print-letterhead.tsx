import React from "react";
import { SHOP_INFO } from "@/lib/constants";

interface PrintLetterheadProps {
  documentTitle: string;
  subtitle?: string;
}

export function PrintLetterhead({ documentTitle, subtitle }: PrintLetterheadProps) {
  return (
    <div className="border-b-2 pb-3 mb-4" style={{ borderColor: "var(--border-strong)" }}>
      <div className="w-full overflow-hidden rounded-sm bg-[#111214]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/sign.jpg"
          alt={`${SHOP_INFO.name} (${SHOP_INFO.banglaName}) letterhead banner`}
          className="w-full h-auto max-h-28 object-contain mx-auto block"
        />
      </div>
      <div className="mt-3 text-center">
        <div className="inline-block border-b-2 border-current pb-0.5 text-sm font-bold uppercase tracking-widest">
          {documentTitle}
        </div>
        <h2 className="mt-1.5 text-xl font-bold tracking-tight">{SHOP_INFO.name}</h2>
        <p className="text-xs mt-0.5" style={{ color: "var(--fg-secondary)" }}>
          {SHOP_INFO.address}
        </p>
        {subtitle ? (
          <p className="text-xs font-semibold mt-1 num" style={{ color: "var(--fg-primary)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}
