/**
 * Guardrails for scripts that can write to a database.
 *
 * The platform injects a DATABASE_URL for unrelated projects into this
 * environment. A migration or seed must never run against a database that
 * cannot be positively identified as the Church Media OS database.
 */

const FORBIDDEN_NAME_PATTERNS = [/personal_writer/i, /arkadia/i, /(^|[-_])ark([-_]|$)/i];

export class UnsafeDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeDatabaseError";
  }
}

export type DatabaseTarget = {
  host: string;
  databaseName: string;
  isLocal: boolean;
};

export function inspectDatabaseUrl(raw: string | undefined): DatabaseTarget {
  if (!raw || raw.trim() === "") {
    throw new UnsafeDatabaseError("DATABASE_URL is not set. Refusing to continue.");
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeDatabaseError("DATABASE_URL is not a valid connection string.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new UnsafeDatabaseError(`Unsupported database protocol "${url.protocol}".`);
  }

  const databaseName = url.pathname.replace(/^\//, "").split("?")[0];
  if (!databaseName) {
    throw new UnsafeDatabaseError("DATABASE_URL does not name a database.");
  }

  const host = url.hostname;
  const expectedName = process.env.EXPECTED_DB_NAME?.trim();
  const forbiddenHosts = (process.env.FORBIDDEN_DATABASE_HOSTS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  if (forbiddenHosts.some((pattern) => host.toLowerCase().includes(pattern))) {
    throw new UnsafeDatabaseError(
      `Refusing to use ${host}: it matches a forbidden host configured in FORBIDDEN_DATABASE_HOSTS.`,
    );
  }

  if (FORBIDDEN_NAME_PATTERNS.some((pattern) => pattern.test(databaseName))) {
    throw new UnsafeDatabaseError(
      `Refusing to use database "${databaseName}": it matches a known unrelated (Arkadia/other) database name.`,
    );
  }

  if (process.env.ARKADIA_DATABASE_URL && raw === process.env.ARKADIA_DATABASE_URL) {
    throw new UnsafeDatabaseError("Refusing to use the Arkadia DATABASE_URL.");
  }

  if (expectedName) {
    if (databaseName !== expectedName) {
      throw new UnsafeDatabaseError(
        `Database "${databaseName}" does not match EXPECTED_DB_NAME "${expectedName}".`,
      );
    }
  } else if (!databaseName.toLowerCase().includes("church_media_os")) {
    throw new UnsafeDatabaseError(
      `Database "${databaseName}" is not identifiable as a Church Media OS database. ` +
        'Rename the Neon database to include "church_media_os" or set EXPECTED_DB_NAME.',
    );
  }

  return {
    host,
    databaseName,
    isLocal: ["localhost", "127.0.0.1", "::1"].includes(host),
  };
}

export function assertSafeDatabaseUrl(raw: string | undefined = process.env.DATABASE_URL): DatabaseTarget {
  return inspectDatabaseUrl(raw);
}

/**
 * Resolves the Church Media OS connection string.
 *
 * CHURCH_MEDIA_OS_DATABASE_URL takes precedence so a platform-injected
 * DATABASE_URL for another project can never be used by accident.
 */
export function resolveDatabaseUrl(): string {
  const explicit = process.env.CHURCH_MEDIA_OS_DATABASE_URL?.trim();
  const url = explicit && explicit.length > 0 ? explicit : process.env.DATABASE_URL;
  assertSafeDatabaseUrl(url);
  return url as string;
}
