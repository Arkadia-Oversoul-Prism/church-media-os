import { describe, expect, it } from "vitest";
import { formatTime, utcToZonedInput, zonedInputToUtc } from "@/lib/format";

/**
 * Regression pin for a latent timezone defect that only appears on some ICU
 * versions. `hour12: false` is the `h24` hour cycle on those builds, so local
 * midnight formats as hour "24" of the SAME day, and the offset lookup returns
 * +25h instead of +1h. Measured on Node 20 / ubuntu-latest CI:
 *   2026-03-07T23:00Z (Lagos midnight) -> {day: "08", hour: "24"} -> +25.00h
 * and on Node 24 the same instant formats as hour "00" -> +1.00h.
 *
 * The repair is to ask for the `h23` cycle explicitly. These nodes assert the
 * behaviour, not the option, so they hold on both ICU versions.
 */
const LAGOS = "Africa/Lagos";
const MIDNIGHT_IN_LAGOS = "2026-03-07T23:00:00.000Z";

describe("timezone midnight handling", () => {
  it("resolves a midnight input to the previous UTC day at the correct offset", () => {
    const resolved = zonedInputToUtc("2026-03-08T00:00", LAGOS);
    expect(resolved.toISOString()).toBe(MIDNIGHT_IN_LAGOS);
  });

  it("formats a midnight instant as 00:00 rather than 24:00", () => {
    expect(formatTime(MIDNIGHT_IN_LAGOS, LAGOS)).toBe("00:00");
  });

  it("round-trips a midnight instant through the datetime-local helper", () => {
    expect(utcToZonedInput(MIDNIGHT_IN_LAGOS, LAGOS)).toBe("2026-03-08T00:00");
    expect(zonedInputToUtc(utcToZonedInput(MIDNIGHT_IN_LAGOS, LAGOS), LAGOS).toISOString()).toBe(MIDNIGHT_IN_LAGOS);
  });

  it("keeps a volunteer join date on the day that was entered", () => {
    // volunteers.ts stores a date-only value as `<date>T00:00` in the institution
    // timezone, which is exactly the midnight path this defect corrupted.
    expect(zonedInputToUtc("2026-03-08T00:00", LAGOS).toISOString().slice(0, 10)).toBe("2026-03-07");
    expect(utcToZonedInput(zonedInputToUtc("2026-03-08T00:00", LAGOS), LAGOS).slice(0, 10)).toBe("2026-03-08");
  });
});
