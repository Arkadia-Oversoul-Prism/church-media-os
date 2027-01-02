import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/version/route";
import {
  ABSENT_REVISION,
  CONFLICT_SOURCE_PAIR,
  PLACEHOLDER_TOKENS,
  REVISION_ENV_VARS,
  classify,
  describe as describeValue,
  isRevision,
  normalize,
  resolveRevisionIdentity,
} from "@/lib/integration/arkadia/revision";

const FULL_SHA = "c49f6e6dd1e72d6aa4fa59670efc06942353ed4e";
const OTHER_SHA = "93acb10fec9466e01aef5335882129c1b4e31717";

const saved = new Map<string, string | undefined>();

function clearAll() {
  for (const name of REVISION_ENV_VARS) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
}

beforeEach(clearAll);

afterEach(() => {
  for (const name of REVISION_ENV_VARS) {
    const value = saved.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  saved.clear();
});

const reader = (values: Record<string, string | undefined>) => (name: string) => values[name];

describe("revision classification", () => {
  it("accepts a full Git object name and an abbreviation", () => {
    expect(classify(FULL_SHA)).toBe("revision");
    expect(classify("93acb10")).toBe("revision");
    expect(isRevision(FULL_SHA)).toBe(true);
  });

  it("folds case and surrounding whitespace, so a padded identifier is still usable", () => {
    expect(normalize("  C49F6E6D  ")).toBe("c49f6e6d");
    expect(classify("  C49F6E6DD1E72D6AA4FA59670EFC06942353ED4E  ")).toBe("revision");
  });

  it("reports an empty value as absent and an explicit token as a placeholder", () => {
    expect(classify(undefined)).toBe("absent");
    expect(classify("")).toBe("absent");
    expect(classify("   ")).toBe("absent");
    expect(classify("N/A")).toBe("placeholder");
    expect(classify("Unknown")).toBe("placeholder");
    for (const token of PLACEHOLDER_TOKENS) {
      if (token === "") continue;
      expect(classify(token)).not.toBe("revision");
    }
  });

  it("rejects non-revisions: tags, branch names, truncations, padding and non-hex", () => {
    for (const value of [
      "v1.2.3",
      "main",
      "feature/thing",
      "z93acb1", // non-hex
      "c49f6e6dd1e72d6aa4fa59670efc06942353ed4e00", // 42 chars, longer than an object name
      "93 acb 10", // internal whitespace survives normalization
      "93acb1", // 6 chars is shorter than the shortest abbreviation
      "  ", // whitespace only
    ]) {
      expect(classify(value)).not.toBe("revision");
    }
  });

  it("accepts every abbreviation length Git permits", () => {
    for (const length of [7, 8, 12, 40]) {
      expect(classify(FULL_SHA.slice(0, length))).toBe("revision");
    }
    expect(classify(FULL_SHA.slice(0, 6))).toBe("invalid");
    expect(classify(`${FULL_SHA}0`)).toBe("invalid");
  });

  it("never echoes the raw value in a diagnostic", () => {
    const secret = "AUTH_SECRET_VALUE_THAT_MUST_NOT_BE_ECHOED";
    expect(describeValue(secret)).not.toContain(secret);
    expect(describeValue("N/A")).not.toContain("N/A");
  });
});

describe("revision resolution", () => {
  it("reports absence explicitly rather than inventing a value", () => {
    const identity = resolveRevisionIdentity(reader({}));
    expect(identity.source_revision).toBe(ABSENT_REVISION);
    expect(identity.revision_source).toBeNull();
    expect(identity.metadata_present).toBe(false);
    expect(identity.revision_conflict).toBe(false);
  });

  it("reports a placeholder as absent metadata, not as a revision", () => {
    const identity = resolveRevisionIdentity(reader({ RENDER_GIT_COMMIT: "N/A" }));
    expect(identity.source_revision).toBe(ABSENT_REVISION);
    expect(identity.metadata_present).toBe(false);
    expect(identity.revision_sources.RENDER_GIT_COMMIT.classification).toBe("placeholder");
  });

  it("follows the declared precedence and names the source it used", () => {
    const identity = resolveRevisionIdentity(
      reader({ RENDER_GIT_COMMIT: OTHER_SHA, GIT_SHA: FULL_SHA }),
    );
    expect(identity.source_revision).toBe(OTHER_SHA);
    expect(identity.revision_source).toBe("RENDER_GIT_COMMIT");
  });

  it("skips an invalid candidate instead of adopting it", () => {
    const identity = resolveRevisionIdentity(
      reader({ CHURCH_MEDIA_OS_SOURCE_REVISION: "main", GIT_COMMIT: FULL_SHA }),
    );
    expect(identity.source_revision).toBe(FULL_SHA);
    expect(identity.revision_source).toBe("GIT_COMMIT");
  });

  it("detects a conflict only when two valid sources disagree", () => {
    const [baked, injected] = CONFLICT_SOURCE_PAIR;
    const agree = resolveRevisionIdentity(reader({ [baked]: FULL_SHA, [injected]: FULL_SHA }));
    expect(agree.revision_conflict).toBe(false);

    const disagree = resolveRevisionIdentity(reader({ [baked]: FULL_SHA, [injected]: OTHER_SHA }));
    expect(disagree.revision_conflict).toBe(true);

    const oneInvalid = resolveRevisionIdentity(reader({ [baked]: FULL_SHA, [injected]: "main" }));
    expect(oneInvalid.revision_conflict).toBe(false);
  });

  it("exposes a value only for a source it validated", () => {
    const identity = resolveRevisionIdentity(
      reader({ RENDER_GIT_COMMIT: OTHER_SHA, CHURCH_MEDIA_OS_SOURCE_REVISION: "v1.0.0" }),
    );
    expect(identity.revision_sources.RENDER_GIT_COMMIT.value).toBe(OTHER_SHA);
    expect(identity.revision_sources.CHURCH_MEDIA_OS_SOURCE_REVISION.value).toBeNull();
  });
});

describe("GET /api/version", () => {
  it("always answers 200 and reports absence rather than failing", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source_revision).toBe(ABSENT_REVISION);
    expect(body.metadata_present).toBe(false);
  });

  it("declares the product, a read-only surface and a versioned schema", async () => {
    const body = await (await GET()).json();
    expect(body.schema).toBe("arkadia.product.version/v1");
    expect(body.service).toBe("church-media-os");
    expect(body.product_id).toBe("church-media-os");
    expect(body.read_only).toBe(true);
    expect(body.canonical_deployment ?? null).toBeNull();
  });

  it("reports the running revision when one is configured", async () => {
    process.env.RENDER_GIT_COMMIT = FULL_SHA;
    const body = await (await GET()).json();
    expect(body.source_revision).toBe(FULL_SHA);
    expect(body.revision_source).toBe("RENDER_GIT_COMMIT");
    expect(body.metadata_present).toBe(true);
    expect(body.revision_conflict).toBe(false);
  });

  it("is not cacheable and not indexable", async () => {
    const response = await GET();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
  });

  it("leaks no non-revision environment value", async () => {
    const secret = "sk_live_must_never_appear_in_the_probe";
    process.env.CHURCH_MEDIA_OS_SECRET = secret;
    process.env.DATABASE_URL = `postgresql://user:${secret}@host/db`;
    process.env.AUTH_SECRET = secret;
    try {
      const body = await (await GET()).json();
      const serialised = JSON.stringify(body);
      expect(serialised).not.toContain(secret);
      expect(Object.keys(body).sort()).toEqual(
        [
          "metadata_present",
          "product_id",
          "read_only",
          "revision_conflict",
          "revision_source",
          "revision_sources",
          "schema",
          "service",
          "source_revision",
          "verification_note",
        ].sort(),
      );
    } finally {
      delete process.env.CHURCH_MEDIA_OS_SECRET;
    }
  });
});

describe("negative controls — the probe must detect what a naive probe would report", () => {
  /**
   * The shape this endpoint replaces. It echoes whatever the provider injected and
   * falls back to the absent token, so a tag or a placeholder is published as if it
   * were a revision and `metadata_present` is always true.
   */
  const naiveProbe = (values: Record<string, string | undefined>) => ({
    source_revision: values.GIT_COMMIT ?? values.RENDER_GIT_COMMIT ?? ABSENT_REVISION,
    metadata_present: true,
  });

  it("flags the naive probe publishing a tag as a revision", () => {
    const naive = naiveProbe({ GIT_COMMIT: "v1.2.3" });
    expect(classify(naive.source_revision)).toBe("invalid");
    expect(naive.metadata_present).toBe(true);

    const repaired = resolveRevisionIdentity(reader({ GIT_COMMIT: "v1.2.3" }));
    expect(repaired.source_revision).toBe(ABSENT_REVISION);
    expect(repaired.metadata_present).toBe(false);
  });

  it("flags the naive probe publishing a placeholder as a revision", () => {
    const naive = naiveProbe({ RENDER_GIT_COMMIT: "N/A" });
    expect(naive.source_revision).toBe("N/A");
    expect(classify(naive.source_revision)).toBe("placeholder");
  });

  it("flags the naive probe silently preferring one side of a conflict", () => {
    const naive = naiveProbe({ GIT_COMMIT: FULL_SHA, RENDER_GIT_COMMIT: OTHER_SHA });
    expect(naive.source_revision).toBe(FULL_SHA);

    const repaired = resolveRevisionIdentity(
      reader({ CHURCH_MEDIA_OS_SOURCE_REVISION: FULL_SHA, RENDER_GIT_COMMIT: OTHER_SHA }),
    );
    expect(repaired.revision_conflict).toBe(true);
  });
});

describe("structural boundary — revision identity must not depend on the database", () => {
  it("does not import prisma", () => {
    const source = readFileSync(path.resolve(__dirname, "../../src/app/api/version/route.ts"), "utf8");
    expect(source).not.toMatch(/prisma/i);
    expect(source).toMatch(/export\s+async\s+function\s+GET/);
  });

  it("reads the environment through the allowlist, not wholesale", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../../src/app/api/version/route.ts"),
      "utf8",
    );
    expect(source).toMatch(/resolveRevisionIdentity/);
    expect(source).not.toMatch(/\.\.\.\s*process\.env/);
    expect(source).not.toMatch(/JSON\.stringify\(\s*process\.env/);
  });
});
