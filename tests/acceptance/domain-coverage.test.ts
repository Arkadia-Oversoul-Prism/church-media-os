import { describe, expect, it } from "vitest";
import {
  AUDITED_TALLY,
  BASELINE_TALLY,
  REGISTER_STATED_TALLY,
  MEDIA_DOMAINS,
  describe as describeEvidence,
  findings,
  loadCorpus,
  measure,
  tally,
  type Corpus,
  type DomainClaim,
  type DomainState,
} from "./domain-contract";

const corpus = loadCorpus();

/** A corpus with one dimension overridden, so a measurement can be made to fail on purpose. */
function withCorpus(overrides: Partial<Corpus>): Corpus {
  return {
    models: overrides.models ?? corpus.models,
    services: overrides.services ?? corpus.services,
    actions: overrides.actions ?? corpus.actions,
    testExists: overrides.testExists ?? corpus.testExists,
  };
}

function table(): string {
  return MEDIA_DOMAINS.map((domain) => {
    const result = measure(domain, corpus);
    const absent =
      result.missing.models.length +
      result.missing.services.length +
      result.missing.actions.length +
      result.missing.tests.length;
    return (
      `  ${domain.id}. ${domain.title}: audited ${domain.audit}, measured ${result.measured}` +
      (absent ? ` (absent: ${describeEvidence(result.missing)})` : "")
    );
  }).join("\n");
}

describe("the Media OS domain contract", () => {
  it("declares the directive's thirteen domains exactly once, in order", () => {
    expect(MEDIA_DOMAINS.map((domain) => domain.id)).toEqual(
      Array.from({ length: 13 }, (_, index) => index + 1),
    );
    expect(new Set(MEDIA_DOMAINS.map((domain) => domain.title)).size).toBe(13);
    expect(MEDIA_DOMAINS.map((domain) => domain.title)).toEqual([
      "Organisation and workspace management",
      "Departments, people, teams and permissions",
      "Production projects and briefs",
      "Editorial calendars and scheduling",
      "Production planning and task management",
      "Equipment and resource management",
      "Media asset library and metadata",
      "Post-production workflows",
      "Review, revision and approvals",
      "Publishing and distribution integrations",
      "Reporting and analytics",
      "Operational finance and costing",
      "Auditability and data protection",
    ]);
  });

  it("reads a corpus that is real, so the measurement is not trivially empty", () => {
    expect(corpus.models.size).toBeGreaterThanOrEqual(30);
    expect(corpus.services.size).toBeGreaterThanOrEqual(15);
    expect(corpus.actions.size).toBeGreaterThanOrEqual(10);
    //  Two polarities: a real path must resolve, and a missing path must not. Without both,
    //  `testExists` could be `() => true` and every test declaration would be self-satisfying.
    expect(corpus.testExists("tests/integration/authorization.test.ts")).toBe(true);
    expect(corpus.testExists("tests/integration/does-not-exist.test.ts")).toBe(false);
  });

  it("measures every domain at or above its audited floor", () => {
    const problems = findings(MEDIA_DOMAINS, corpus);
    expect(problems, `${problems.join("\n")}\n\nmeasured table:\n${table()}`).toEqual([]);
  });

  it("reports the measured tally and has not regressed below the pulse-05 audit", () => {
    const counts = tally(MEDIA_DOMAINS, corpus);
    expect(counts.PRESENT + counts.PARTIAL + counts.ABSENT).toBe(13);

    //  The audited tally is derived from the thirteen rows, so it cannot disagree with them.
    const audited = AUDITED_TALLY;
    expect(audited.PRESENT + audited.PARTIAL + audited.ABSENT).toBe(13);
    expect(audited).toEqual({ PRESENT: 6, PARTIAL: 4, ABSENT: 3 });

    expect(
      counts.PRESENT,
      `PRESENT domains fell to ${counts.PRESENT}; the pulse-05 audit measured ${audited.PRESENT}\n\n${table()}`,
    ).toBeGreaterThanOrEqual(audited.PRESENT);
    expect(
      counts.ABSENT,
      `ABSENT domains grew to ${counts.ABSENT}; the pulse-05 audit measured ${audited.ABSENT}\n\n${table()}`,
    ).toBeLessThanOrEqual(audited.ABSENT);
  });

  it("holds the tally measured at this contract's base revision", () => {
    //  A floor set to the pulse-05 audit is satisfied by any state better than it, which means a
    //  regression from thirteen PRESENT domains back to seven would pass every floor. This is the
    //  assertion that makes the improvement the contract records an improvement it requires.
    const counts = tally(MEDIA_DOMAINS, corpus);
    expect(
      counts,
      `the measured tally moved away from the base revision's 13/0/0\n\n${table()}`,
    ).toEqual(BASELINE_TALLY);
    expect(counts.PRESENT).toBeGreaterThanOrEqual(BASELINE_TALLY.PRESENT);
    expect(counts.PARTIAL).toBeLessThanOrEqual(BASELINE_TALLY.PARTIAL);
    expect(counts.ABSENT).toBeLessThanOrEqual(BASELINE_TALLY.ABSENT);
  });

  it("records the register's prose tally as inconsistent with its own thirteen rows", () => {
    //  The register summarises its table as "6 PRESENT, 3 PARTIAL, 3 ABSENT", which accounts for
    //  twelve domains. The table has thirteen rows and four of them are PARTIAL. The derived
    //  tally is the count the table describes; the prose summary is off by one PARTIAL.
    const stated = REGISTER_STATED_TALLY;
    expect(stated.PRESENT + stated.PARTIAL + stated.ABSENT).toBe(12);
    expect(AUDITED_TALLY).not.toEqual(stated);
    expect(AUDITED_TALLY.PARTIAL - stated.PARTIAL).toBe(1);
    //  Every other bucket agrees, so the discrepancy is isolated to the PARTIAL count rather
    //  than being a wholesale difference of opinion about the audit.
    expect(AUDITED_TALLY.PRESENT).toBe(stated.PRESENT);
    expect(AUDITED_TALLY.ABSENT).toBe(stated.ABSENT);
  });

  it("resolves every declared item for a domain it measures PRESENT", () => {
    for (const domain of MEDIA_DOMAINS) {
      const result = measure(domain, corpus);
      if (result.measured !== "PRESENT") continue;
      expect(result.missing, `${domain.title} is PRESENT but did not resolve`).toEqual({
        models: [],
        services: [],
        actions: [],
        tests: [],
      });
      expect(result.found).toBe(result.declared);
      expect(result.declared).toBeGreaterThan(0);
    }
  });

  it("declares a derived domain as derived, so an absent model is stated and not forgotten", () => {
    for (const domain of MEDIA_DOMAINS) {
      if (domain.requires.models.length > 0) continue;
      //  A domain with no model must say why. Reporting reads other domains' rows; it owns no
      //  table, and that is a design fact rather than an omission.
      expect(domain.derived, `${domain.title} declares no model and is not marked derived`).toBe(
        true,
      );
    }
    expect(MEDIA_DOMAINS.filter((domain) => domain.derived).map((domain) => domain.id)).toEqual([11]);
  });
});

describe("the contract can fail, which is what makes it evidence", () => {
  it("a domain loses PRESENT when one of its declared models is removed from the corpus", () => {
    const domain = MEDIA_DOMAINS.find((candidate) => candidate.id === 4)!;
    expect(measure(domain, corpus).measured).toBe("PRESENT");

    const withoutEditorial = new Set(corpus.models);
    withoutEditorial.delete("EditorialEntry");
    const broken = measure(domain, withCorpus({ models: withoutEditorial }));

    expect(broken.measured).toBe("PARTIAL");
    expect(broken.missing.models).toEqual(["EditorialEntry"]);
    expect(broken.found).toBeLessThan(broken.declared);
  });

  it("a domain loses PRESENT when one of its declared tests is removed from the tree", () => {
    const domain = MEDIA_DOMAINS.find((candidate) => candidate.id === 12)!;
    const broken = measure(
      domain,
      withCorpus({ testExists: (path) => path !== "tests/unit/finance-money.test.ts" && corpus.testExists(path) }),
    );

    expect(broken.measured).toBe("PARTIAL");
    expect(broken.missing.tests).toEqual(["tests/unit/finance-money.test.ts"]);
  });

  it("an empty corpus measures every domain ABSENT, so no domain passes by default", () => {
    const empty = withCorpus({
      models: new Set<string>(),
      services: new Set<string>(),
      actions: new Set<string>(),
      testExists: () => false,
    });
    for (const domain of MEDIA_DOMAINS) {
      expect(measure(domain, empty).measured, domain.title).toBe("ABSENT");
    }
    expect(tally(MEDIA_DOMAINS, empty)).toEqual({ PRESENT: 0, PARTIAL: 0, ABSENT: 13 });
  });

  it("the floor detector reports a domain that falls below its audited state", () => {
    //  A synthetic claim whose audit floor is PRESENT but whose evidence cannot resolve. If
    //  `findings` returned [] here it could not detect the regression it exists to detect.
    const regressed: DomainClaim = {
      id: 99,
      title: "Synthetic domain",
      audit: "PRESENT" as DomainState,
      requires: { models: ["NoSuchModel"], services: [], actions: [], tests: [] },
      auditGap: [],
    };

    expect(findings([regressed], corpus)).toHaveLength(1);
    expect(findings([regressed], corpus)[0]).toContain("below its audited floor PRESENT");
    //  Positive control: the same claim with its evidence intact is not reported.
    expect(findings([MEDIA_DOMAINS[0]], corpus)).toEqual([]);
  });
});
