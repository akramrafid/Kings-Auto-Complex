/**
 * Keeps a Bangladeshi mobile number as 01 plus up to nine digits, however it is entered: the whole
 * number, only the part after 01, or pasted with +880. No mobile has 0, 1 or 2 after the 01, so
 * those digits are the prefix typed a second time.
 */
export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^(01)?880?(?=1[3-9]\d{8}$)/, "");
  return `01${digits.replace(/^[0-2]+/, "")}`.slice(0, 11);
}
