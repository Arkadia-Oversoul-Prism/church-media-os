import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { firebaseIdentityConfig } from "@/lib/env";

const KEYS = [
  "FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
] as const;

const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function configure(overrides: Partial<Record<(typeof KEYS)[number], string | undefined>> = {}) {
  const values: Record<string, string | undefined> = {
    FIREBASE_PROJECT_ID: "arkadia-2d4a7",
    NEXT_PUBLIC_FIREBASE_API_KEY: "public-web-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "arkadia-2d4a7.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "arkadia-2d4a7",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:2:web:3",
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("Firebase identity configuration", () => {
  it("accepts a browser and server configuration for the same project", () => {
    configure();
    const config = firebaseIdentityConfig();
    expect(config.ok).toBe(true);
    if (config.ok) {
      expect(config.projectId).toBe("arkadia-2d4a7");
      expect(config.client.projectId).toBe(config.projectId);
    }
  });

  it("accepts a custom auth domain that is not a firebaseapp.com domain", () => {
    configure({ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "auth.church.example" });
    expect(firebaseIdentityConfig().ok).toBe(true);
  });

  it("rejects a browser configuration for a different project", () => {
    configure({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: "another-project" });
    const config = firebaseIdentityConfig();
    expect(config.ok).toBe(false);
    if (!config.ok) expect(config.code).toBe("project-mismatch");
  });

  it("rejects an auth domain that belongs to another project", () => {
    configure({ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "another-project.firebaseapp.com" });
    const config = firebaseIdentityConfig();
    expect(config.ok).toBe(false);
    if (!config.ok) expect(config.code).toBe("auth-domain-mismatch");
  });

  it("rejects an incomplete browser configuration", () => {
    configure({ NEXT_PUBLIC_FIREBASE_APP_ID: undefined });
    const config = firebaseIdentityConfig();
    expect(config.ok).toBe(false);
    if (!config.ok) expect(config.code).toBe("client-incomplete");
  });

  it("rejects a missing server project", () => {
    configure({ FIREBASE_PROJECT_ID: undefined });
    const config = firebaseIdentityConfig();
    expect(config.ok).toBe(false);
    if (!config.ok) expect(config.code).toBe("server-project-missing");
  });
});
