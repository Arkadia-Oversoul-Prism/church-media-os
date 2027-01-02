import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

type Step = { name?: string; run?: string; env?: Record<string, string> };
type Job = {
  services?: Record<string, { image?: string; env?: Record<string, string> }>;
  env?: Record<string, string>;
  steps: Step[];
};

const workflowPath = path.resolve(__dirname, "../../.github/workflows/ci.yml");
const workflow = load(readFileSync(workflowPath, "utf8")) as { jobs: Record<string, Job> };
const job = workflow.jobs.verify;

const readWorkflow = (file: string) =>
  load(readFileSync(path.resolve(__dirname, `../../.github/workflows/${file}`), "utf8")) as {
    on?: unknown;
    jobs: Record<string, Job>;
  };

type PullRequestTrigger = { present: boolean; branches?: string[] | null };

/**
 * GitHub selects `pull_request` workflows on the PR's BASE branch. A `branches`
 * filter therefore hides the gate from any PR stacked on a feature branch, and
 * the skipped job reports nothing at all. This mirrors that selection rule:
 * an absent filter selects every base, an absent trigger selects nothing.
 */
const pullRequestTriggerOf = (file: string): PullRequestTrigger => {
  const triggers = (readWorkflow(file).on ?? {}) as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(triggers, "pull_request")) return { present: false };
  const value = triggers.pull_request;
  const branches =
    value && typeof value === "object" && !Array.isArray(value)
      ? ((value as { branches?: string[] }).branches ?? null)
      : null;
  return { present: true, branches };
};

const selectsPullRequestBase = (trigger: PullRequestTrigger, base: string): boolean => {
  if (!trigger.present) return false;
  if (!trigger.branches || trigger.branches.length === 0) return true;
  return trigger.branches.includes(base);
};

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

describe("the built artefact proves it can name the commit serving it", () => {
  const smokeIndex = job.steps.findIndex((step) => /scripts\/smoke\.mjs/.test(step.run ?? ""));
  const smokeStep = job.steps[smokeIndex];

  it("serves the build and runs the smoke check in CI at all", () => {
    // Without this step the smoke script is a local convenience and the revision
    // probe is proven only in-process, never over the surface a deployment serves.
    expect(smokeIndex, "no CI step runs scripts/smoke.mjs").toBeGreaterThan(-1);
    expect(smokeStep.run).toMatch(/npm start/);
    expect(smokeStep.run).toMatch(/node scripts\/smoke\.mjs/);
  });

  it("runs the smoke check after the production build it exercises", () => {
    const build = indexOfRun(/npm run build/);
    expect(build, "production build step missing").toBeGreaterThan(-1);
    expect(smokeIndex).toBeGreaterThan(build);
  });

  it("supplies the revision through the variable a real Render deployment injects", () => {
    expect(smokeStep.env?.RENDER_GIT_COMMIT).toBe("${{ github.sha }}");
  });

  // Negative control: the assertion inside the smoke script is only meaningful if
  // an unconfigured process is reported as unobservable rather than smoothed into a
  // revision. Proving that on the pure resolver keeps this control offline.
  it("would report a process with no revision as unobservable", async () => {
    const { resolveRevisionIdentity } = await import("@/lib/integration/arkadia/revision");
    const identity = resolveRevisionIdentity(() => undefined);
    expect(identity.metadata_present).toBe(false);
    expect(identity.source_revision).toBe("unknown");
  });
});

describe("every pull request is selected for verification, whatever its base branch", () => {
  const gates = ["ci.yml", "validate.yml"] as const;
  const stackedBase = "feat/arkadia-readonly-integration-adapter";

  it.each(gates)("%s runs for a pull request based on a feature branch", (file) => {
    expect(selectsPullRequestBase(pullRequestTriggerOf(file), stackedBase)).toBe(true);
  });

  it.each(gates)("%s runs for a pull request based on main", (file) => {
    expect(selectsPullRequestBase(pullRequestTriggerOf(file), "main")).toBe(true);
  });

  it("still restricts push verification to main so a branch push is not gated twice", () => {
    for (const file of gates) {
      const push = (readWorkflow(file).on as { push?: { branches?: string[] } }).push;
      expect(push?.branches, `${file} must keep a push filter`).toBeDefined();
      expect(push?.branches).toContain("main");
    }
  });

  // Negative control: the detector must report the pre-repair shape as a defect,
  // otherwise the assertions above would pass on any workflow at all.
  it("reports the base-filtered shape it replaced as not selecting a stacked PR", () => {
    const before: PullRequestTrigger = { present: true, branches: ["main"] };
    expect(selectsPullRequestBase(before, stackedBase)).toBe(false);
    expect(selectsPullRequestBase(before, "main")).toBe(true);
  });

  it("reports a workflow with no pull_request trigger as selecting nothing", () => {
    expect(selectsPullRequestBase({ present: false }, stackedBase)).toBe(false);
    expect(selectsPullRequestBase({ present: false }, "main")).toBe(false);
  });
});
