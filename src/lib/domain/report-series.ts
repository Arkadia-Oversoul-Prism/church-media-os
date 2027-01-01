import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";

/**
 * Time-series arithmetic for operational reports. Kept free of Prisma so the
 * bucketing and trend rules can be unit tested against a fixed clock.
 *
 * A window is bucketed by the institution's calendar days, not by UTC days: a
 * service that starts at 23:30 in Lagos belongs to that Lagos day, which is the
 * day an operator reads off the rota.
 */

export type SeriesBucket = { index: number; fromDay: string; toDay: string; count: number };

export type TrendDirection = "UP" | "DOWN" | "FLAT" | "UNKNOWN";

/**
 * `UNKNOWN` is not `FLAT`. A window whose first half holds no observations has
 * no baseline to compare against, so the change is undefined rather than zero.
 * `percentChange` is `null` in that case for the same reason.
 */
export type Trend = {
  previous: number;
  current: number;
  delta: number;
  percentChange: number | null;
  direction: TrendDirection;
  basis: "halves" | "zero_baseline";
};

/** Weekly buckets, capped so a year-long window stays readable. */
export function bucketCountFor(days: number): number {
  return Math.min(12, Math.max(1, Math.ceil(days / 7)));
}

function daysBetweenIso(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00.000Z`);
  const end = Date.parse(`${endIso}T00:00:00.000Z`);
  return Math.round((end - start) / 86_400_000);
}

function minDay(a: string, b: string): string {
  return a <= b ? a : b;
}

/**
 * Buckets covering `[from, to]` exactly: the first bucket starts on the day the
 * window opens and the last bucket ends on the day it closes, so no in-window
 * record can fall outside every bucket.
 */
export function seriesBuckets(
  from: Date,
  to: Date,
  timeZone: string,
  buckets: number,
): { fromDay: string; toDay: string }[] {
  const fromDay = dayKeyInZone(from, timeZone);
  const toDay = dayKeyInZone(to, timeZone);
  const totalDays = daysBetweenIso(fromDay, toDay) + 1;
  const size = Math.max(1, Math.ceil(totalDays / Math.max(1, buckets)));

  const out: { fromDay: string; toDay: string }[] = [];
  let start = fromDay;
  while (start <= toDay) {
    const end = minDay(addDays(start, size - 1), toDay);
    out.push({ fromDay: start, toDay: end });
    start = addDays(end, 1);
  }
  return out;
}

/** Assign each instant to the bucket holding its calendar day in the window's zone. */
export function countIntoBuckets(
  instants: readonly Date[],
  buckets: readonly { fromDay: string; toDay: string }[],
  timeZone: string,
): SeriesBucket[] {
  const counts = buckets.map(() => 0);
  for (const instant of instants) {
    const day = dayKeyInZone(instant, timeZone);
    const index = buckets.findIndex((bucket) => bucket.fromDay <= day && day <= bucket.toDay);
    if (index >= 0) counts[index] += 1;
  }
  return buckets.map((bucket, index) => ({ index, ...bucket, count: counts[index] }));
}

/** The first day of the window's second half; both halves are non-empty. */
export function halfBoundary(fromDay: string, toDay: string): string {
  const totalDays = daysBetweenIso(fromDay, toDay) + 1;
  return addDays(fromDay, Math.ceil(totalDays / 2));
}

/**
 * Split the window's observations into the two halves the trend compares, so the
 * halves partition the window regardless of how many buckets are drawn.
 */
export function halfCounts(
  instants: readonly Date[],
  from: Date,
  to: Date,
  timeZone: string,
): { previous: number; current: number; boundaryDay: string } {
  const fromDay = dayKeyInZone(from, timeZone);
  const toDay = dayKeyInZone(to, timeZone);
  const boundaryDay = halfBoundary(fromDay, toDay);

  let previous = 0;
  let current = 0;
  for (const instant of instants) {
    const day = dayKeyInZone(instant, timeZone);
    if (day < fromDay || day > toDay) continue;
    if (day < boundaryDay) previous += 1;
    else current += 1;
  }
  return { previous, current, boundaryDay };
}

export function trendOf(previous: number, current: number): Trend {
  const delta = current - previous;
  if (previous === 0) {
    return { previous, current, delta, percentChange: null, direction: "UNKNOWN", basis: "zero_baseline" };
  }
  const direction: TrendDirection = delta > 0 ? "UP" : delta < 0 ? "DOWN" : "FLAT";
  return {
    previous,
    current,
    delta,
    percentChange: Math.round((delta / previous) * 100),
    direction,
    basis: "halves",
  };
}

export type MeasureSeries = {
  key: string;
  label: string;
  unit: string;
  buckets: number[];
  total: number;
  trend: Trend;
};

export function measureSeries(
  key: string,
  label: string,
  unit: string,
  instants: readonly Date[],
  from: Date,
  to: Date,
  timeZone: string,
  buckets: readonly { fromDay: string; toDay: string }[],
): MeasureSeries {
  const bucketed = countIntoBuckets(instants, buckets, timeZone);
  const halves = halfCounts(instants, from, to, timeZone);
  return {
    key,
    label,
    unit,
    buckets: bucketed.map((bucket) => bucket.count),
    total: bucketed.reduce((sum, bucket) => sum + bucket.count, 0),
    trend: trendOf(halves.previous, halves.current),
  };
}
