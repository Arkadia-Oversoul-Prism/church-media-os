import { AppError } from "@/lib/errors";

/**
 * Money is held as integer minor units, never as a float. The scale is fixed at
 * two decimals, which is the minor unit of every currency this deployment
 * records; an amount that cannot be expressed at that scale is refused rather
 * than rounded, because a silently rounded cost is a wrong cost.
 */
export const MINOR_UNIT_SCALE = 2;
export const MINOR_FACTOR = 100;

const DECIMAL = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

function invalidAmount(field: string, detail: string): AppError {
  return new AppError(`${field} ${detail}`, { status: 400, code: "INVALID_AMOUNT" });
}

/**
 * Parses a major-unit decimal ("1250", "1250.5", "1250.50") into minor units.
 * Refuses zero, negatives, separators and anything finer than the minor unit.
 * Zero is refused on purpose: a line or a cost that does not exist is absent,
 * not zero, and recording zero would make "unknown" indistinguishable from
 * "spent nothing".
 */
export function parseAmountToMinor(input: unknown, field = "Amount"): bigint {
  const raw =
    typeof input === "number" ? String(input) : typeof input === "string" ? input.trim() : "";
  if (!raw) throw invalidAmount(field, "is required.");
  const match = DECIMAL.exec(raw);
  if (!match) {
    throw invalidAmount(
      field,
      "must be a positive number with at most two decimal places (for example 1250 or 1250.50).",
    );
  }
  const whole = match[1];
  const fraction = (match[2] ?? "").padEnd(MINOR_UNIT_SCALE, "0");
  const minor = BigInt(whole) * BigInt(MINOR_FACTOR) + BigInt(fraction);
  if (minor <= BigInt(0)) throw invalidAmount(field, "must be greater than zero.");
  return minor;
}

/** Converts stored minor units to a major-unit number for display and arithmetic. */
export function minorToMajor(minor: number | bigint): number {
  return Number(minor) / MINOR_FACTOR;
}

/** Renders stored minor units in the institution's currency. */
export function formatMinor(minor: number | bigint | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    minimumFractionDigits: MINOR_UNIT_SCALE,
    maximumFractionDigits: MINOR_UNIT_SCALE,
  }).format(minorToMajor(minor));
}

export function sumMinor(values: Iterable<number | bigint>): bigint {
  let total = BigInt(0);
  for (const value of values) total += BigInt(value);
  return total;
}
