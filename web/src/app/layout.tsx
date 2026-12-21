import type { Metadata } from "next";
import { Hanken_Grotesk, JetBrains_Mono, Noto_Sans_Bengali } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const hankenGrotesk = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-hanken",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains",
  display: "swap",
});

const notoSansBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  weight: ["400", "600", "700"],
  variable: "--font-bengali",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Kings Auto Complex — Workshop Operations",
    template: "%s | Kings Auto Complex",
  },
  description:
    "Kings Auto Complex counter POS, job cards, estimates, payroll, inventory, and financial reconciliation suite — Chattogram.",
};

const DIRECTION_CONTRACT_COMMENT = `<!--
THESIS: Kings Auto Complex's bespoke Precision Automotive Atelier Specification Folio replaces generic SaaS card grids with hairline-ruled counter sheets, instant keyboard throughput, and dealership-grade A4 bilingual paperwork.
OWN-WORLD: Uncoated workshop alabaster (#F5F4F0/#FFFFFF) paired with an obsidian carbon command rail (#111214), 1px steel hairlines (#DEDBD1), forged brass-gold action plates (#F0BE28 on #111214), accessible bronze-gold text (#7C5600), and intentional Carbon Night-Shift dark mode.
STORY: Staff and owner recognize the shop's exact workflow at a glance, complete multi-row sale memos and job cards from the keyboard, and trust every reconciled Taka.
FIRST VIEWPORT: Obsidian left rail with brand emblem + sticky utility strip (Ctrl+K search, 4 counter quick actions) framing an asymmetric operational folio with reversed dark settlement ledger and tabular figures.
FORM: Precision Automotive Atelier Specification Folio (Assigned Index 6 of 7; seed key 488ac227; raised with single-glance status coding, reversed focal total plate, 1px hairline grid, muted archive rosters, and pure scale hierarchy).
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
-->`;

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('kac-theme');if(t==='dark'){document.documentElement.setAttribute('data-theme','dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${hankenGrotesk.variable} ${jetbrainsMono.variable} ${notoSansBengali.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <div
          hidden
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: DIRECTION_CONTRACT_COMMENT }}
        />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
