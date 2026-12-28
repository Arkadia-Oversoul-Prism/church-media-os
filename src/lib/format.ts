const DEFAULT_TIMEZONE = "Africa/Lagos";

export function formatDate(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

export function formatShortDate(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone,
  }).format(date);
}

export function formatTime(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
}

export function formatDateTime(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  return `${formatDate(value, timeZone)} · ${formatTime(value, timeZone)}`;
}

export function formatServiceLabel(
  service: { title: string; startsAt: Date | string },
  timeZone = DEFAULT_TIMEZONE,
): string {
  return `${service.title} · ${formatDate(service.startsAt, timeZone)}`;
}

export function formatRelative(value: Date | string, now = new Date()): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const diffMs = date.getTime() - now.getTime();
  const minutes = Math.round(diffMs / 60000);
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return formatter.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 60) return formatter.format(days, "day");
  const months = Math.round(days / 30);
  if (Math.abs(months) < 24) return formatter.format(months, "month");
  return formatter.format(Math.round(days / 365), "year");
}

export function formatCurrency(amount: number | string | null | undefined, currency = "NGN"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const value = typeof amount === "string" ? Number(amount) : amount;
  if (Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function humanize(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function tzOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - date.getTime();
}

/** Converts a `datetime-local` value expressed in the institution timezone into a UTC Date. */
export function zonedInputToUtc(input: string, timeZone = DEFAULT_TIMEZONE): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(input.trim());
  if (!match) throw new Error("Invalid date value");
  const [, year, month, day, hour = "00", minute = "00"] = match;
  const naiveUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  const guess = new Date(naiveUtc);
  const offset = tzOffsetMs(guess, timeZone);
  const adjusted = new Date(naiveUtc - offset);
  const secondOffset = tzOffsetMs(adjusted, timeZone);
  return new Date(naiveUtc - secondOffset);
}

/** Formats a Date as a `datetime-local` input value in the institution timezone. */
export function utcToZonedInput(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function utcToZonedDateInput(value: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  return utcToZonedInput(value, timeZone).split("T")[0];
}

export function greetingFor(timeZone = DEFAULT_TIMEZONE): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(new Date()),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
