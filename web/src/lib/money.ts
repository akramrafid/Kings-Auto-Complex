import Decimal from "decimal.js";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = Decimal | string | number | null | undefined;

export function toDecimal(value: MoneyInput): Decimal {
  if (value instanceof Decimal) return value;
  if (value === null || value === undefined) return new Decimal(0);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return new Decimal(0);
    return new Decimal(value.toString());
  }
  const trimmed = value.trim();
  if (!trimmed) return new Decimal(0);
  try {
    return new Decimal(trimmed);
  } catch {
    return new Decimal(0);
  }
}

export function addMoney(...values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0));
}

export function subMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).minus(toDecimal(b));
}

export function mulMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).times(toDecimal(b));
}

export function percentOf(amount: MoneyInput, percent: MoneyInput): Decimal {
  return toDecimal(amount).times(toDecimal(percent)).dividedBy(100).toDecimalPlaces(2);
}

export function toMoneyString(value: MoneyInput): string {
  return toDecimal(value).toDecimalPlaces(2).toFixed(2);
}

export function toMoneyNumber(value: MoneyInput): number {
  return Number(toDecimal(value).toDecimalPlaces(2).toFixed(2));
}

/**
 * Formats an amount in Bangladeshi Taka with Indian/lakh grouping and two decimals:
 * e.g. 123456 -> "৳ 1,23,456.00", -250 -> "-৳ 250.00"
 */
export function formatTaka(value: MoneyInput, options?: { compact?: boolean; signed?: boolean }): string {
  const dec = toDecimal(value).toDecimalPlaces(2);
  const isNeg = dec.isNegative();
  const abs = dec.abs();

  if (options?.compact) {
    const n = abs.toNumber();
    const prefix = isNeg ? "-৳ " : options.signed && !abs.isZero() ? "+৳ " : "৳ ";
    if (n >= 10_000_000) return `${prefix}${(n / 10_000_000).toFixed(2)}Cr`;
    if (n >= 100_000) return `${prefix}${(n / 100_000).toFixed(2)}L`;
    if (n >= 1_000) return `${prefix}${(n / 1_000).toFixed(1)}K`;
    return `${prefix}${n.toFixed(0)}`;
  }

  const fixed = abs.toFixed(2);
  const [intPart = "0", fracPart = "00"] = fixed.split(".");
  const grouped = groupLakh(intPart);
  const sign = isNeg ? "-" : options?.signed && !abs.isZero() ? "+" : "";
  return `${sign}৳ ${grouped}.${fracPart}`;
}

function groupLakh(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}
