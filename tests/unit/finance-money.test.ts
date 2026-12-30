import { describe, expect, it } from "vitest";
import { formatMinor, minorToMajor, parseAmountToMinor, sumMinor } from "@/lib/domain/money";
import { AppError } from "@/lib/errors";

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  throw new Error("expected the call to refuse the amount");
}

describe("money", () => {
  it("parses whole and fractional major units into exact minor units", () => {
    expect(parseAmountToMinor("1250")).toBe(BigInt(125_000));
    expect(parseAmountToMinor("1250.5")).toBe(BigInt(125_050));
    expect(parseAmountToMinor("1250.05")).toBe(BigInt(125_005));
    expect(parseAmountToMinor("0.01")).toBe(BigInt(1));
    expect(parseAmountToMinor(" 42.00 ")).toBe(BigInt(4_200));
  });

  it("refuses precision below the minor unit instead of rounding it away", () => {
    expect(code(() => parseAmountToMinor("10.005"))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor("10.999"))).toBe("INVALID_AMOUNT");
  });

  it("refuses zero, negatives and separators", () => {
    expect(code(() => parseAmountToMinor("0"))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor("0.00"))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor("-5"))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor("1,250.00"))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor(""))).toBe("INVALID_AMOUNT");
    expect(code(() => parseAmountToMinor(undefined))).toBe("INVALID_AMOUNT");
  });

  it("formats stored minor units in the institution currency", () => {
    expect(formatMinor(125_000, "NGN")).toContain("1,250.00");
    expect(formatMinor(0, "NGN")).toContain("0.00");
    expect(formatMinor(null, "NGN")).toBe("—");
    expect(minorToMajor(BigInt(12_345))).toBeCloseTo(123.45, 10);
  });

  it("sums minor units without floating point drift", () => {
    const cents = [BigInt(10), BigInt(20), BigInt(30)];
    expect(sumMinor(cents)).toBe(BigInt(60));
    expect(sumMinor([])).toBe(BigInt(0));
    // 0.1 + 0.2 in floats is 0.30000000000000004; in minor units it is exact.
    expect(Number(sumMinor([BigInt(10), BigInt(20)]))).toBe(30);
  });
});
