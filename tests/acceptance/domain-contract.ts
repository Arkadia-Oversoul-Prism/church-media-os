/**
 * The directive's thirteen Media OS domains, as an executable contract.
 *
 * Farm OS has carried this since pulse 06 (`rhema-farm-os/tests/acceptance/domain-contract.ts`);
 * Media OS has not, so every claim about its domain completeness has been prose. The programme
 * register still records the pulse-05 audit — "6 PRESENT, 3 PARTIAL, 3 ABSENT" measured at
 * `f53fe438` — and nothing has been able to notice that work landed after it.
 *
 * `measure()` resolves each domain's state from the repository at test time, so a state is never
 * a claim about prose. A missing declared item is how a gap is expressed, which makes the gap
 * list mechanical rather than remembered.
 *
 * Media OS is not Farm OS: it serves mutations through Next.js server actions
 * (`src/app/actions/*.ts`) rather than `route.ts` handlers, and only nine API routes exist. So
 * the evidence a domain must produce here is a Prisma model, a domain service, optionally a
 * server action, and a test — the shape this application actually has. Declaring API routes
 * would have made every domain unprovable for a reason that has nothing to do with the domain.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type DomainState = "PRESENT" | "PARTIAL" | "ABSENT";

const STATE_RANK: Record<DomainState, number> = { ABSENT: 0, PARTIAL: 1, PRESENT: 2 };

export type EvidenceSpec = {
  models: string[];
  services: string[];
  actions: string[];
  tests: string[];
};

export type DomainClaim = {
  id: number;
  title: string;
  /**
   * The state the pulse-05 register audit recorded at `f53fe438`. A floor: improvement is
   * allowed, regression is not. It is deliberately *not* this file's own measurement — a floor
   * set to what the author just observed would pass by construction.
   */
  audit: DomainState;
  requires: EvidenceSpec;
  /** What a `PARTIAL`/`ABSENT` audit row was missing, in the register's own words. */
  auditGap: string[];
  /**
   * True for a domain the directive requires but which is legitimately derived rather than
   * stored — reporting reads other domains' rows and owns no table of its own. Stating this
   * explicitly stops "no model" from being indistinguishable from "model forgotten".
   */
  derived?: boolean;
};

export type Corpus = {
  models: Set<string>;
  services: Set<string>;
  actions: Set<string>;
  testExists: (path: string) => boolean;
};

export type Measurement = {
  measured: DomainState;
  resolved: EvidenceSpec;
  missing: EvidenceSpec;
  /** Total declared evidence items, and how many resolved. */
  declared: number;
  found: number;
};

const DOMAIN_ROOT = join(process.cwd(), "src/lib/domain");
const ACTION_ROOT = join(process.cwd(), "src/app/actions");

function tsFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".ts"))
    .map((entry) => entry.slice(0, -3));
}

export function loadCorpus(): Corpus {
  const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");
  return {
    models: new Set([...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map((match) => match[1])),
    services: new Set(tsFiles(DOMAIN_ROOT)),
    actions: new Set(tsFiles(ACTION_ROOT)),
    testExists: (path) => existsSync(join(process.cwd(), path)),
  };
}

function split(spec: EvidenceSpec): [keyof EvidenceSpec, string][] {
  return [
    ...spec.models.map((name) => ["models", name] as [keyof EvidenceSpec, string]),
    ...spec.services.map((name) => ["services", name] as [keyof EvidenceSpec, string]),
    ...spec.actions.map((name) => ["actions", name] as [keyof EvidenceSpec, string]),
    ...spec.tests.map((name) => ["tests", name] as [keyof EvidenceSpec, string]),
  ];
}

function empty(): EvidenceSpec {
  return { models: [], services: [], actions: [], tests: [] };
}

export function measure(claim: DomainClaim, corpus: Corpus): Measurement {
  const resolved = empty();
  const missing = empty();
  let declared = 0;

  for (const [kind, name] of split(claim.requires)) {
    declared += 1;
    const present =
      kind === "tests" ? corpus.testExists(name) : (corpus[kind] as Set<string>).has(name);
    (present ? resolved : missing)[kind].push(name);
  }

  const found = declared - (missing.models.length + missing.services.length +
    missing.actions.length + missing.tests.length);

  //  PRESENT is every declared item resolving. PARTIAL is some. ABSENT is a domain with no
  //  resolvable evidence at all - which is what the directive's "no model at all" meant.
  const measured: DomainState =
    found === declared ? "PRESENT" : found === 0 ? "ABSENT" : "PARTIAL";

  return { measured, resolved, missing, declared, found };
}

export function describe(spec: EvidenceSpec): string {
  const parts = (Object.keys(spec) as (keyof EvidenceSpec)[])
    .filter((kind) => spec[kind].length > 0)
    .map((kind) => `${kind}: ${spec[kind].join(", ")}`);
  return parts.length > 0 ? parts.join("; ") : "nothing";
}

export function tally(claims: readonly DomainClaim[], corpus: Corpus) {
  const counts: Record<DomainState, number> = { PRESENT: 0, PARTIAL: 0, ABSENT: 0 };
  for (const claim of claims) counts[measure(claim, corpus).measured] += 1;
  return counts;
}

/** Every domain that measured below its audited floor, with the items that did not resolve. */
export function findings(claims: readonly DomainClaim[], corpus: Corpus): string[] {
  const out: string[] = [];
  for (const claim of claims) {
    const result = measure(claim, corpus);
    if (STATE_RANK[result.measured] < STATE_RANK[claim.audit]) {
      out.push(
        `domain ${claim.id} (${claim.title}) measured ${result.measured}, ` +
          `below its audited floor ${claim.audit} - absent: ${describe(result.missing)}`,
      );
    }
  }
  return out;
}

/**
 * The directive's thirteen required Media OS domains, in the directive's order.
 *
 * `audit` and `auditGap` are transcribed from the programme register's DELIVERABLE 2 table,
 * which was measured at pulse 05 against `f53fe438`. They are kept verbatim so that when the
 * measurement disagrees with the register, the disagreement is visible in one file rather than
 * silently reconciled.
 */
export const MEDIA_DOMAINS: readonly DomainClaim[] = [
  {
    id: 1,
    title: "Organisation and workspace management",
    audit: "PRESENT",
    requires: {
      models: ["Institution", "Membership", "Role", "User"],
      services: ["settings"],
      actions: ["settings", "bootstrap"],
      tests: ["tests/integration/authorization.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 2,
    title: "Departments, people, teams and permissions",
    audit: "PRESENT",
    requires: {
      models: ["Department", "VolunteerProfile", "VolunteerSkill", "TrainingRecord"],
      services: ["volunteers", "guards"],
      actions: ["volunteers"],
      tests: ["tests/integration/authorization.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 3,
    title: "Production projects and briefs",
    audit: "PARTIAL",
    requires: {
      models: ["Project", "CreativeBrief", "ProjectDeliverable"],
      services: ["projects"],
      actions: ["projects"],
      tests: ["tests/integration/projects.test.ts"],
    },
    auditGap: ["no project or brief entity; nothing carried a creative brief or a project lifecycle"],
  },
  {
    id: 4,
    title: "Editorial calendars and scheduling",
    audit: "ABSENT",
    requires: {
      models: ["EditorialEntry"],
      services: ["editorial", "editorial-window"],
      actions: ["editorial"],
      tests: [
        "tests/integration/editorial-calendar.test.ts",
        "tests/unit/editorial-window.test.ts",
      ],
    },
    auditGap: ["no calendar model and no scheduling surface; 'calendar' matched only page copy"],
  },
  {
    id: 5,
    title: "Production planning and task management",
    audit: "PRESENT",
    requires: {
      models: ["ProductionTask", "TaskNote", "Service", "ServiceAssignment"],
      services: ["tasks", "services"],
      actions: ["production", "services"],
      tests: ["tests/integration/tasks.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 6,
    title: "Equipment and resource management",
    audit: "PRESENT",
    requires: {
      models: ["Equipment", "EquipmentCustody", "MaintenanceRecord", "Incident", "ServiceEquipment"],
      services: ["equipment"],
      actions: ["equipment"],
      tests: ["tests/integration/equipment.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 7,
    title: "Media asset library and metadata",
    audit: "PRESENT",
    requires: {
      models: ["MediaAsset", "MediaVersion", "ArchiveRecord"],
      services: ["media", "archive"],
      actions: ["media", "archive"],
      tests: ["tests/integration/media.test.ts", "tests/integration/archive-overview.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 8,
    title: "Post-production workflows",
    audit: "PARTIAL",
    requires: {
      models: ["PostProductionRun", "PostProductionStageRecord"],
      services: ["post-production"],
      actions: ["post-production"],
      tests: ["tests/integration/post-production.test.ts"],
    },
    auditGap: ["no editing/render stage tracking and no review-to-render handoff"],
  },
  {
    id: 9,
    title: "Review, revision and approvals",
    audit: "PRESENT",
    requires: {
      models: ["MediaReview"],
      services: ["media"],
      actions: ["media"],
      tests: ["tests/integration/media-review.test.ts"],
    },
    auditGap: [],
  },
  {
    id: 10,
    title: "Publishing and distribution integrations",
    audit: "ABSENT",
    requires: {
      models: ["DistributionDestination", "DistributionRecord", "DistributionDispatchAttempt"],
      services: ["distribution", "distribution-dispatch"],
      actions: ["distribution"],
      tests: [
        "tests/integration/distribution.test.ts",
        "tests/integration/distribution-dispatch.test.ts",
        "tests/unit/dispatch-transport.test.ts",
      ],
    },
    auditGap: ["no channel, destination, schedule or distribution adapter; nothing left the system"],
  },
  {
    id: 11,
    title: "Reporting and analytics",
    audit: "PARTIAL",
    derived: true,
    requires: {
      models: [],
      services: ["reports", "report-series", "overview"],
      actions: [],
      tests: ["tests/integration/reports.test.ts", "tests/unit/report-series.test.ts"],
    },
    auditGap: ["no time-series or trend analysis; counts without direction"],
  },
  {
    id: 12,
    title: "Operational finance and costing",
    audit: "ABSENT",
    requires: {
      models: ["Budget", "BudgetLine", "CostEntry"],
      services: ["finance", "money"],
      actions: ["finance"],
      tests: ["tests/integration/finance.test.ts", "tests/unit/finance-money.test.ts"],
    },
    auditGap: ["no budget, cost or finance model; Institution.currency was the only money field"],
  },
  {
    id: 13,
    title: "Auditability and data protection",
    audit: "PARTIAL",
    requires: {
      models: ["ActivityEvent", "RetentionPolicy", "DataSubjectRequest", "RedactionEntry"],
      services: ["data-protection"],
      actions: ["data-protection"],
      tests: [
        "tests/integration/data-protection.test.ts",
        "tests/unit/data-protection-retention.test.ts",
      ],
    },
    auditGap: ["no retention, export or erasure policy"],
  },
];

/**
 * The audited tally at `f53fe438`, derived from the `audit` fields above rather than restated.
 *
 * A second hand-maintained copy of a number is a copy that drifts. Deriving it means the tally
 * and the thirteen rows cannot disagree.
 */
export const AUDITED_TALLY: Record<DomainState, number> = MEDIA_DOMAINS.reduce(
  (counts, domain) => ({ ...counts, [domain.audit]: counts[domain.audit] + 1 }),
  { PRESENT: 0, PARTIAL: 0, ABSENT: 0 } as Record<DomainState, number>,
);

/**
 * The tally the register states in prose: "6 PRESENT, 3 PARTIAL, 3 ABSENT before this pulse".
 *
 * Kept verbatim because it is wrong, and the correction belongs in a test rather than in a
 * silently rewritten document. The register's own thirteen-row table holds four `PARTIAL` rows
 * (3, 8, 11, 13), and 6 + 3 + 3 = 12 accounts for twelve domains, not thirteen. The prose
 * summary is off by one `PARTIAL`; `AUDITED_TALLY` is the count its table actually describes.
 */
export const REGISTER_STATED_TALLY: Record<DomainState, number> = {
  PRESENT: 6,
  PARTIAL: 3,
  ABSENT: 3,
};

/**
 * The tally measured at this contract's base revision, `eb494e07` (the tip of the seven-head
 * Media OS stack).
 *
 * The audited tally alone is a weak guard: it only refuses to fall back to `f53fe438`, so a
 * regression from thirteen `PRESENT` domains to seven would satisfy every floor and pass. Pinning
 * the measured tally is what makes the improvement the contract records also the improvement the
 * contract requires. It is the same reason Farm OS pins `PRESENT >= 7` alongside its audit.
 */
export const BASELINE_TALLY: Record<DomainState, number> = {
  PRESENT: 13,
  PARTIAL: 0,
  ABSENT: 0,
};
