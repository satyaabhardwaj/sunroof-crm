import { describe, expect, it } from "vitest";
import { formatLakh, formatMoney, formatRupeeInput, rupeesToPaise } from "../money";

describe("rupeesToPaise (money is whole paise, never floats)", () => {
  it.each([
    ["150000", 15_000_000],
    ["1,50,000", 15_000_000],
    ["₹ 1,50,000", 15_000_000],
    ["150000.5", 15_000_050],
    ["150000.05", 15_000_005],
    ["0.1", 10],
    ["0.29", 29], // 0.29 * 100 is 28.999… in floating point; parsing keeps it exact
    ["1234567.89", 123_456_789],
    ["0", 0],
  ])("%s → %d paise", (text, paise) => expect(rupeesToPaise(text)).toBe(paise));

  it.each(["", "abc", "-500", "1.234", "1e5", "12..5", "₹"])("rejects %j", (text) => expect(rupeesToPaise(text)).toBeNull());
});

describe("formatting", () => {
  it("uses Indian digit grouping", () => {
    expect(formatMoney(15_000_000)).toBe("₹1,50,000");
    expect(formatMoney(123_456_789)).toBe("₹12,34,567.89");
    expect(formatMoney(null)).toBe("—");
    expect(formatRupeeInput(15_000_050)).toBe("1,50,000.5");
  });
  it("round-trips through the input box", () => {
    for (const paise of [1, 99, 100, 15_000_005, 4_000_000_000]) expect(rupeesToPaise(formatRupeeInput(paise))).toBe(paise);
  });
  it("summarises in lakh and crore", () => {
    expect(formatLakh(40 * 100_000 * 100)).toBe("₹40 lakh");
    expect(formatLakh(1_250_000 * 100)).toBe("₹12.5 lakh");
    expect(formatLakh(2 * 10_000_000 * 100)).toBe("₹2 crore");
  });
});

import { cn } from "../utils";
describe("cn keeps colour and size classes together", () => {
  it("does not treat the type scale as a colour", () => {
    expect(cn("text-primary-foreground", "text-callout")).toBe("text-primary-foreground text-callout");
    expect(cn("text-callout", "text-body")).toBe("text-body");
    expect(cn("px-3", "pl-7")).toBe("px-3 pl-7");
  });
});

describe("formatMoney paise", () => {
  it("shows two decimals when there are paise, none when whole", async () => {
    const { formatMoney } = await import("../money");
    expect(formatMoney(9420780)).toBe("₹94,207.80");
    expect(formatMoney(15701300)).toBe("₹1,57,013");
    expect(formatMoney(4790227)).toBe("₹47,902.27");
  });
});
