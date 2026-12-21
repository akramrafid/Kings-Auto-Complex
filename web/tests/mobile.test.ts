import { describe, expect, it } from "vitest";
import { normalizeMobile } from "@/lib/mobile";

/** Types keys one at a time, as the memo form sees them. */
function typeInto(start: string, keys: string, replaceSelection: boolean): string {
  return [...keys].reduce((value, key, i) => normalizeMobile(i === 0 && replaceSelection ? key : value + key), start);
}

describe("normalizeMobile", () => {
  it.each([
    ["tabbing in (which selects 01) and typing the whole number", "01712345678", true],
    ["clicking after 01 and typing the whole number", "01712345678", false],
    ["typing only the part after 01", "712345678", false],
    ["typing without the leading 0", "1712345678", true],
  ])("gives the right number when %s", (_how, keys, replaceSelection) => {
    expect(typeInto("01", keys, replaceSelection)).toBe("01712345678");
  });

  it.each([
    ["+880 1712-345678", "01712345678"],
    ["8801712345678", "01712345678"],
    ["01+8801712345678", "01712345678"], // pasted after the 01 already in the box
    ["01880123456", "01880123456"], // a real 018 number, not a country code
    ["017123456789", "01712345678"], // one digit too many
    ["", "01"],
    ["abc", "01"],
  ])("turns %j into %j", (raw, expected) => {
    expect(normalizeMobile(raw)).toBe(expected);
  });
});
