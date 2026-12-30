export const SHOP_INFO = {
  name: "Kings Auto Complex",
  banglaName: "কিংস অটো কমপ্লেক্স",
  address: "(Beside Kolka CNG Pump, Shagorika, P.C Road, Chattogram.)",
  shortAddress: "Shagorika, P.C Road, Chattogram",
  phone: "01639227150",
} as const;

/** Who can be named on an invoice as having made it. */
export const INVOICE_CREATORS = ["Rafsun", "Ikti", "Karim", "Hamid", "Emam Manager"] as const;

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
  { value: "due", label: "Due", shortLabel: "Due" },
  { value: "cash", label: "Cash Paid", shortLabel: "Cash" },
  { value: "bkash", label: "bKash Paid", shortLabel: "bKash" },
  { value: "nagad", label: "Nagad Paid", shortLabel: "Nagad" },
  { value: "card", label: "Card Paid", shortLabel: "Card" },
  { value: "account", label: "Accounts Pay", shortLabel: "Accounts Pay" },
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]["value"];

/** Authorized account holders who can receive an Accounts Pay settlement. */
export const ACCOUNT_PAY_HOLDERS = ["Rafsun", "Ikti", "Karim", "Hamid"] as const;
export type AccountPayHolder = (typeof ACCOUNT_PAY_HOLDERS)[number];

export function isAccountPayHolder(value: string | null | undefined): value is AccountPayHolder {
  return typeof value === "string" && (ACCOUNT_PAY_HOLDERS as readonly string[]).includes(value);
}

/** Only these 4 authorized references can issue a Counter Due. */
export const DUE_REFERENCES = ["Rafsun", "Hamid", "Ikti", "Karim"] as const;
export type DueReference = (typeof DUE_REFERENCES)[number];

export function isDueReference(value: string | null | undefined): value is DueReference {
  return typeof value === "string" && (DUE_REFERENCES as readonly string[]).includes(value);
}

export const DUE_COLLECTION_CHANNELS = [
  { value: "cash", label: "Cash" },
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "card", label: "Card" },
  { value: "account", label: "Accounts Pay" },
] as const;

export type DueCollectionChannel = (typeof DUE_COLLECTION_CHANNELS)[number]["value"];

export const PAGE_SIZE = 20;
