import { describe, expect, it } from "vitest";
import { addDays, dayKeyInZone, isFutureSlot, resolveEditorialWindow } from "@/lib/domain/editorial-window";

const LAGOS = "Africa/Lagos";

describe("editorial calendar window", () => {
  it("defaults to an inclusive 28-day window starting today in the institution timezone", () => {
    const now = new Date("2026-03-10T09:00:00.000Z");
    const window = resolveEditorialWindow({}, LAGOS, now);

    expect(window.fromDay).toBe("2026-03-10");
    expect(window.toDay).toBe("2026-04-06");
    expect(window.days).toBe(28);
    expect(window.from.toISOString()).toBe("2026-03-09T23:00:00.000Z");
  });

  it("honours an explicit range and counts both endpoints", () => {
    const window = resolveEditorialWindow({ from: "2026-03-01", to: "2026-03-07" }, LAGOS);
    expect(window.fromDay).toBe("2026-03-01");
    expect(window.toDay).toBe("2026-03-07");
    expect(window.days).toBe(7);
  });

  it("makes the upper bound exclusive, so the last day is fully included", () => {
    const window = resolveEditorialWindow({ from: "2026-03-01", to: "2026-03-07" }, LAGOS);
    expect(window.to.toISOString()).toBe("2026-03-07T23:00:00.000Z");
    const lastMoment = new Date("2026-03-07T22:59:00.000Z");
    const nextDay = new Date("2026-03-07T23:00:00.000Z");
    expect(lastMoment >= window.from && lastMoment < window.to).toBe(true);
    expect(nextDay < window.to).toBe(false);
  });

  it("clamps a reversed range instead of returning an empty one", () => {
    const window = resolveEditorialWindow({ from: "2026-03-10", to: "2026-03-01" }, LAGOS);
    expect(window.fromDay).toBe("2026-03-10");
    expect(window.toDay).toBe("2026-04-06");
    expect(window.days).toBe(28);
  });

  it("clamps an oversized range to the maximum span", () => {
    const window = resolveEditorialWindow({ from: "2026-01-01", to: "2028-01-01" }, LAGOS);
    expect(window.days).toBe(366);
    expect(window.toDay).toBe(addDays("2026-01-01", 365));
  });

  it("ignores unusable query values rather than failing the read", () => {
    const now = new Date("2026-03-10T09:00:00.000Z");
    const window = resolveEditorialWindow({ from: "not-a-date", to: "2026-13-99" }, LAGOS, now);
    expect(window.fromDay).toBe("2026-03-10");
    expect(window.days).toBe(28);
  });

  it("rejects impossible calendar dates that match the shape", () => {
    const now = new Date("2026-03-10T09:00:00.000Z");
    const window = resolveEditorialWindow({ from: "2026-02-31", to: "2026-03-05" }, LAGOS, now);
    expect(window.fromDay).toBe("2026-03-10");
    expect(Number.isNaN(window.days)).toBe(false);
  });

  it("resolves the day key in the institution timezone, not UTC", () => {
    expect(dayKeyInZone(new Date("2026-03-10T23:30:00.000Z"), LAGOS)).toBe("2026-03-11");
    expect(dayKeyInZone(new Date("2026-03-10T22:30:00.000Z"), LAGOS)).toBe("2026-03-10");
  });

  it("crosses month and year boundaries correctly", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("treats only strictly future instants as schedulable", () => {
    const now = new Date("2026-03-10T09:00:00.000Z");
    expect(isFutureSlot(new Date("2026-03-10T09:00:01.000Z"), now)).toBe(true);
    expect(isFutureSlot(new Date("2026-03-10T09:00:00.000Z"), now)).toBe(false);
    expect(isFutureSlot(new Date("2026-03-10T08:59:59.000Z"), now)).toBe(false);
  });
});
