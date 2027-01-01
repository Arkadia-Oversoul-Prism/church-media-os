import { describe, expect, it } from "vitest";
import { addDays, dayKeyInZone, dayStartInZone } from "@/lib/domain/editorial-window";
import {
  bucketCountFor,
  countIntoBuckets,
  halfBoundary,
  halfCounts,
  measureSeries,
  seriesBuckets,
  trendOf,
} from "@/lib/domain/report-series";

const LAGOS = "Africa/Lagos";

/** A window whose first and last instants fall on the named calendar days in `timeZone`. */
function windowOf(fromDay: string, toDay: string, timeZone = LAGOS) {
  return {
    from: dayStartInZone(fromDay, timeZone),
    to: new Date(dayStartInZone(addDays(toDay, 1), timeZone).getTime() - 1),
    timeZone,
  };
}

describe("report series bucketing", () => {
  it("draws weekly buckets and caps a long window at twelve", () => {
    expect(bucketCountFor(7)).toBe(1);
    expect(bucketCountFor(30)).toBe(5);
    expect(bucketCountFor(90)).toBe(12);
    expect(bucketCountFor(365)).toBe(12);
  });

  it("covers the window exactly, with no gap and no overlap", () => {
    const { from, to, timeZone } = windowOf("2026-01-01", "2026-03-31");
    const buckets = seriesBuckets(from, to, timeZone, 12);

    expect(buckets[0].fromDay).toBe(dayKeyInZone(from, timeZone));
    expect(buckets[buckets.length - 1].toDay).toBe(dayKeyInZone(to, timeZone));
    for (let index = 1; index < buckets.length; index += 1) {
      expect(buckets[index].fromDay).toBe(addDays(buckets[index - 1].toDay, 1));
    }
  });

  it("counts a late-evening instant on its own calendar day, not its UTC day", () => {
    // 23:30 UTC on 2026-01-01 is 00:30 on 2026-01-02 in Lagos.
    const instant = new Date("2026-01-01T23:30:00.000Z");
    expect(dayKeyInZone(instant, LAGOS)).toBe("2026-01-02");

    const { from, to } = windowOf("2026-01-01", "2026-01-04");
    const buckets = seriesBuckets(from, to, LAGOS, 4);
    const counted = countIntoBuckets([instant], buckets, LAGOS);

    const hit = counted.find((bucket) => bucket.count === 1);
    expect(hit).toBeDefined();
    expect(hit?.fromDay).toBe("2026-01-02");
    expect(counted.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(1);
  });

  it("drops an instant outside the window rather than folding it into an edge bucket", () => {
    const { from, to } = windowOf("2026-02-01", "2026-02-10");
    const buckets = seriesBuckets(from, to, LAGOS, 2);
    const counted = countIntoBuckets([new Date("2026-01-15T12:00:00.000Z")], buckets, LAGOS);
    expect(counted.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(0);
  });
});

describe("report series trend", () => {
  it("splits the window into two non-empty halves that partition it", () => {
    expect(halfBoundary("2026-01-01", "2026-01-10")).toBe("2026-01-06");
    expect(halfBoundary("2026-01-01", "2026-01-09")).toBe("2026-01-06");

    const { from, to, timeZone } = windowOf("2026-01-01", "2026-01-10");
    const instants = [
      new Date("2026-01-02T10:00:00.000Z"),
      new Date("2026-01-03T10:00:00.000Z"),
      new Date("2026-01-08T10:00:00.000Z"),
    ];
    const halves = halfCounts(instants, from, to, timeZone);
    expect(halves.previous).toBe(2);
    expect(halves.current).toBe(1);
    expect(halves.previous + halves.current).toBe(instants.length);
  });

  it("reports a rise, a fall and a flat window", () => {
    expect(trendOf(1, 3)).toMatchObject({ direction: "UP", delta: 2, percentChange: 200, basis: "halves" });
    expect(trendOf(4, 1)).toMatchObject({ direction: "DOWN", delta: -3, percentChange: -75 });
    expect(trendOf(2, 2)).toMatchObject({ direction: "FLAT", delta: 0, percentChange: 0 });
  });

  it("reports an unknown trend when the first half holds no observations", () => {
    const trend = trendOf(0, 5);
    expect(trend.direction).toBe("UNKNOWN");
    expect(trend.percentChange).toBeNull();
    expect(trend.delta).toBe(5);
    expect(trend.basis).toBe("zero_baseline");
  });

  it("keeps the series total equal to the trend's two halves", () => {
    const { from, to, timeZone } = windowOf("2026-01-01", "2026-03-31");
    const instants = [
      new Date("2026-01-05T09:00:00.000Z"),
      new Date("2026-02-20T09:00:00.000Z"),
      new Date("2026-03-30T09:00:00.000Z"),
    ];
    const buckets = seriesBuckets(from, to, timeZone, bucketCountFor(90));
    const series = measureSeries("x", "X", "units", instants, from, to, timeZone, buckets);
    const halves = halfCounts(instants, from, to, timeZone);

    expect(series.total).toBe(3);
    expect(series.buckets.reduce((sum, count) => sum + count, 0)).toBe(series.total);
    expect(halves.previous + halves.current).toBe(series.total);
    expect(series.trend.previous + series.trend.current).toBe(series.total);
  });
});
