import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

type Step = { name?: string; run?: string };
type Job = {
  services?: Record<string, { image?: string; env?: Record<string, string> }>;
  env?: Record<string, string>;
  steps: Step[];
};

const workflowPath = path.resolve(__dirname, "../../.github/workflows/ci.yml");
const workflow = load(readFileSync(workflowPath, "utf8")) as { jobs: Record<string, Job> };
const job = workflow.jobs.verify;

const indexOfRun = (pattern: RegExp) =>
  job.steps.findIndex((step) => pattern.test(step.run ?? ""));

describe("CI verification job supplies the database its tests need", () => {
  it("declares a PostgreSQL service container named after the test database", () => {
    expect(job.services?.postgres?.image).toMatch(/^postgres:/);
    expect(job.services?.postgres?.env?.POSTGRES_DB).toBe("church_media_os_test");
  });

  it("points every database URL at that isolated service, never a shared database", () => {
    for (const key of ["DATABASE_URL", "CHURCH_MEDIA_OS_DATABASE_URL", "TEST_DATABASE_URL"]) {
      const raw = job.env?.[key];
      expect(raw, `${key} must be set for the verification job`).toBeTruthy();
      const url = new URL(raw as string);
      expect(url.hostname).toBe("127.0.0.1");
      expect(url.port).toBe("5432");
      expect(url.pathname).toBe("/church_media_os_test");
    }
  });

  it("applies migrations after installing and before running the suite", () => {
    const install = indexOfRun(/npm ci/);
    const migrate = indexOfRun(/npm run db:migrate/);
    const tests = indexOfRun(/npm test/);
    expect(install, "install step missing").toBeGreaterThan(-1);
    expect(migrate, "migration step missing").toBeGreaterThan(-1);
    expect(tests, "test step missing").toBeGreaterThan(-1);
    expect(migrate).toBeGreaterThan(install);
    expect(migrate).toBeLessThan(tests);
  });

  it("leaves EXPECTED_DB_NAME unset so the guard's own unit test stays meaningful", () => {
    // inspectDatabaseUrl rejects the sample URL "…/church_media_os" whenever
    // EXPECTED_DB_NAME is set to a different name, so a job-level value turns
    // tests/unit/database-safety.test.ts red. The test database name already
    // contains "church_media_os", so no expectation is needed here.
    expect(job.env?.EXPECTED_DB_NAME).toBeUndefined();
  });
});
