import React from "react";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ClockCircle,
  CreditCard,
  HandCoins,
  Info,
  MinusCircle,
} from "@/components/ui/icons";

type BadgeVariant =
  | "cash"
  | "bkash"
  | "nagad"
  | "card"
  | "account"
  | "due"
  | "unpaid"
  | "paid"
  | "remaining"
  | "archived"
  | "neutral";

interface BadgeSpec {
  label: string;
  jewelBg: string;
  jewelBorder?: string;
  tone?: "danger" | "muted";
  icon: React.ReactNode;
}

const ICON_CLS = "h-3 w-3";

const SPECS: Record<BadgeVariant, BadgeSpec> = {
  cash: {
    label: "Cash",
    jewelBg: "linear-gradient(180deg, #169458 0%, #0d6e40 100%)",
    icon: <Banknote className={ICON_CLS} />,
  },
  bkash: {
    label: "bKash",
    jewelBg: "#ffffff",
    jewelBorder: "rgba(226, 19, 110, 0.28)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/bkash-logo.png"
        alt=""
        width={14}
        height={14}
        className="h-3.5 w-3.5 object-contain"
      />
    ),
  },
  nagad: {
    label: "Nagad",
    jewelBg: "#ffffff",
    jewelBorder: "rgba(242, 101, 34, 0.34)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/nagad-logo.png"
        alt=""
        width={14}
        height={14}
        className="h-3.5 w-3.5 object-contain"
      />
    ),
  },
  card: {
    label: "Card",
    jewelBg: "linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%)",
    icon: <CreditCard className={ICON_CLS} />,
  },
  account: {
    label: "Accounts Pay",
    jewelBg: "#ffffff",
    jewelBorder: "rgba(33, 133, 213, 0.34)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/account-pay-icon.png"
        alt=""
        width={15}
        height={15}
        className="h-3.5 w-3.5 object-contain rounded-full"
      />
    ),
  },
  due: {
    label: "Due",
    jewelBg: "linear-gradient(180deg, #d97706 0%, #b45309 100%)",
    icon: <HandCoins className={ICON_CLS} />,
  },
  unpaid: {
    label: "Unpaid",
    jewelBg: "linear-gradient(180deg, #dc2626 0%, #b41818 100%)",
    tone: "danger",
    icon: <AlertCircle className={ICON_CLS} />,
  },
  paid: {
    label: "Paid",
    jewelBg: "linear-gradient(180deg, #169458 0%, #0d6e40 100%)",
    icon: <CheckCircle2 className={ICON_CLS} />,
  },
  remaining: {
    label: "Remaining",
    jewelBg: "linear-gradient(180deg, #d97706 0%, #b45309 100%)",
    icon: <ClockCircle className={ICON_CLS} />,
  },
  archived: {
    label: "Inactive",
    jewelBg: "linear-gradient(180deg, #646973 0%, #484d56 100%)",
    tone: "muted",
    icon: <MinusCircle className={ICON_CLS} />,
  },
  neutral: {
    label: "Info",
    jewelBg: "linear-gradient(180deg, #525760 0%, #3a3e46 100%)",
    tone: "muted",
    icon: <Info className={ICON_CLS} />,
  },
};

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const key = (status.toLowerCase() in SPECS ? status.toLowerCase() : "neutral") as BadgeVariant;
  const spec = SPECS[key];

  return (
    <span className="kac-badge" data-tone={spec.tone}>
      <span
        className="kac-badge-jewel"
        style={{
          background: spec.jewelBg,
          border: spec.jewelBorder ? `1px solid ${spec.jewelBorder}` : undefined,
        }}
        aria-hidden="true"
      >
        {spec.icon}
      </span>
      <span>{label ?? spec.label}</span>
    </span>
  );
}
