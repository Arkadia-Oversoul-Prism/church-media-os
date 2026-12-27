import { zonedInputToUtc } from "@/lib/format";

/**
 * Pure calendar-window arithmetic. Kept free of Prisma so the boundary rules can
 * be unit tested directly: a window is an inclusive range of days in the
 * institution's timezone, converted to a half-open UTC interval for the query.
 */

export const DEFAULT_WINDOW_DAYS = 28;
export const MAX_WINDOW_DAYS = 366;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A shape-valid string is not a date: ``2026-13-99`` matches the pattern and
 * would otherwise produce NaN arithmetic on the window.
 */
function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
  );
}

export type EditorialWindow = {
  from: Date;
  to: Date;
  fromDay: string;
  toDay: string;
  days: number;
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function addDays(isoDay: string, days: number): string {
  const [year, month, day] = isoDay.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

export function dayKeyInZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function dayStartInZone(isoDay: string, timeZone: string): Date {
  return zonedInputToUtc(`${isoDay}T00:00`, timeZone);
}

function daysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00.000Z`);
  const end = Date.parse(`${endIso}T00:00:00.000Z`);
  return Math.round((end - start) / 86_400_000);
}

/**
 * Resolve a calendar window from untrusted query parameters.
 *
 * An unusable range is clamped rather than rejected: a stale bookmark must not
 * break the page, and the clamp is deterministic so the read is reproducible.
 */
export function resolveEditorialWindow(
  params: { from?: string; to?: string } = {},
  timeZone: string,
  now: Date = new Date(),
): EditorialWindow {
  const requestedFrom = isIsoDay(params.from) ? params.from : null;
  const requestedTo = isIsoDay(params.to) ? params.to : null;

  const fromDay = requestedFrom ?? dayKeyInZone(now, timeZone);
  let toDay = requestedTo ?? addDays(fromDay, DEFAULT_WINDOW_DAYS - 1);

  if (daysBetween(fromDay, toDay) < 0) {
    toDay = addDays(fromDay, DEFAULT_WINDOW_DAYS - 1);
  }
  if (daysBetween(fromDay, toDay) + 1 > MAX_WINDOW_DAYS) {
    toDay = addDays(fromDay, MAX_WINDOW_DAYS - 1);
  }

  const days = daysBetween(fromDay, toDay) + 1;
  return {
    from: dayStartInZone(fromDay, timeZone),
    to: dayStartInZone(addDays(toDay, 1), timeZone),
    fromDay,
    toDay,
    days,
  };
}

/** A slot must be strictly in the future to be scheduled. */
export function isFutureSlot(slot: Date, now: Date = new Date()): boolean {
  return slot.getTime() > now.getTime();
}
