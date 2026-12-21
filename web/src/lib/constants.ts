export const SHOP_INFO = {
  name: "Kings Auto Complex",
  banglaName: "কিংস অটো কমপ্লেক্স",
  address: "(Beside Kolka CNG Pump, Shagorika, P.C Road, Chattogram.)",
  shortAddress: "Shagorika, P.C Road, Chattogram",
} as const;

export const CAR_COLORS = [
  { value: "black", label: "Black" },
  { value: "white", label: "White" },
  { value: "red wine", label: "Red Wine" },
  { value: "mica blue", label: "Mica Blue" },
  { value: "blue", label: "Blue" },
  { value: "sky blue", label: "Sky Blue" },
  { value: "gray", label: "Gray" },
  { value: "golden", label: "Golden" },
  { value: "silver", label: "Silver" },
  { value: "bronze", label: "Bronze" },
  { value: "pearl white", label: "Pearl White" },
  { value: "cheery", label: "Cheery" },
  { value: "red", label: "Red" },
  { value: "green", label: "Green" },
  { value: "yellow", label: "Yellow" },
  { value: "orange", label: "Orange" },
  { value: "pink", label: "Pink" },
] as const;

export const PAYMENT_STATUSES = [
  { value: "unpaid", label: "Unpaid", shortLabel: "Unpaid" },
  { value: "cash", label: "Cash Paid", shortLabel: "Cash" },
  { value: "bkash", label: "bKash Paid", shortLabel: "bKash" },
  { value: "nagad", label: "Nagad Paid", shortLabel: "Nagad" },
  { value: "card", label: "Card Paid", shortLabel: "Card" },
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]["value"];

export const PAGE_SIZE = 20;
