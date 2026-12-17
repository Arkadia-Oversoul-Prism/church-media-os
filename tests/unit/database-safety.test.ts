import { describe, expect, it } from "vitest";
import { inspectDatabaseUrl, UnsafeDatabaseError } from "@/lib/db/safety";

const VALID = "postgresql://user:pass@ep-example.neon.tech/church_media_os?sslmode=require";

describe("database safety guard", () => {
  it("accepts a database identifiable as Church Media OS", () => {
    const target = inspectDatabaseUrl(VALID);
    expect(target.databaseName).toBe("church_media_os");
    expect(target.isLocal).toBe(false);
  });

  it("refuses an unrelated Arkadia database", () => {
    expect(() => inspectDatabaseUrl("postgresql://u:p@host/personal_writer")).toThrow(UnsafeDatabaseError);
    expect(() => inspectDatabaseUrl("postgresql://u:p@host/arkadia_prod")).toThrow(UnsafeDatabaseError);
  });

  it("refuses a missing connection string", () => {
    expect(() => inspectDatabaseUrl(undefined)).toThrow(UnsafeDatabaseError);
    expect(() => inspectDatabaseUrl("")).toThrow(UnsafeDatabaseError);
  });

  it("refuses a non-postgres protocol", () => {
    expect(() => inspectDatabaseUrl("mysql://u:p@host/church_media_os")).toThrow(UnsafeDatabaseError);
  });

  it("honours EXPECTED_DB_NAME", () => {
    process.env.EXPECTED_DB_NAME = "church_media_os";
    try {
      expect(inspectDatabaseUrl(VALID).databaseName).toBe("church_media_os");
      expect(() => inspectDatabaseUrl("postgresql://u:p@host/church_media_os_other")).toThrow(UnsafeDatabaseError);
    } finally {
      delete process.env.EXPECTED_DB_NAME;
    }
  });
});
