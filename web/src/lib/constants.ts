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

export const MONTH_TO_MONTH_PAIRS = [
  { key: "jan_feb", name: "Jan–Feb", startMonth: 1, endMonth: 2 },
  { key: "feb_mar", name: "Feb–Mar", startMonth: 2, endMonth: 3 },
  { key: "mar_apr", name: "Mar–Apr", startMonth: 3, endMonth: 4 },
  { key: "apr_may", name: "Apr–May", startMonth: 4, endMonth: 5 },
  { key: "may_jun", name: "May–Jun", startMonth: 5, endMonth: 6 },
  { key: "jun_jul", name: "Jun–Jul", startMonth: 6, endMonth: 7 },
  { key: "jul_aug", name: "Jul–Aug", startMonth: 7, endMonth: 8 },
  { key: "aug_sep", name: "Aug–Sep", startMonth: 8, endMonth: 9 },
  { key: "sep_oct", name: "Sep–Oct", startMonth: 9, endMonth: 10 },
  { key: "oct_nov", name: "Oct–Nov", startMonth: 10, endMonth: 11 },
  { key: "nov_dec", name: "Nov–Dec", startMonth: 11, endMonth: 12 },
  { key: "dec_jan", name: "Dec–Jan", startMonth: 12, endMonth: 1 },
] as const;

export const PAGE_SIZE = 20;
