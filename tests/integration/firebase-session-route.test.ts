import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, { value: string; options?: Record<string, unknown> }>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => cookieJar.get(name),
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      cookieJar.set(name, { value, options });
    },
    delete: (name: string) => cookieJar.delete(name),
  }),
}));

import { POST } from "@/app/api/auth/session/route";
import { readSession, SESSION_COOKIE } from "@/lib/auth/session";
import { createSigningContext, signFirebaseToken } from "../helpers/firebase";

const PROJECT = "arkadia-2d4a7";
const AUTH_SECRET = "test-only-session-secret-that-is-long-enough";
const ENV_KEYS = [
  "FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
  "AUTH_SECRET",
] as const;
const saved = new Map<string, string | undefined>();

function setConfig(overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {}) {
  const values: Record<string, string | undefined> = {
    FIREBASE_PROJECT_ID: PROJECT,
    NEXT_PUBLIC_FIREBASE_API_KEY: "public-web-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:2:web:3",
    AUTH_SECRET,
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function responseCookieValue(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!match) throw new Error(`Missing ${SESSION_COOKIE} response cookie.`);
  return match[1];
}

function request(idToken: string) {
  return new Request("http://localhost/api/auth/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
}

beforeEach(() => {
  cookieJar.clear();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  setConfig();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("POST /api/auth/session", () => {
  it("accepts a valid token for the configured project and creates a session", async () => {
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);
    const token = signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: PROJECT, uid: "arkadia-user-one" });

    const response = await POST(request(token));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=lax");
    cookieJar.set(SESSION_COOKIE, { value: responseCookieValue(response) });
    await expect(readSession()).resolves.toMatchObject({ uid: "arkadia-user-one", provider: "firebase" });
  });

  it("rejects a token minted for another Firebase project", async () => {
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);
    const token = signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: "another-project" });

    const response = await POST(request(token));

    expect(response.status).toBe(401);
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("rejects an expired token", async () => {
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);
    const now = Math.floor(Date.now() / 1000);
    const token = signFirebaseToken(ctx.privateKey, ctx.kid, {
      projectId: PROJECT,
      now,
      overrides: { exp: now - 120 },
    });

    const response = await POST(request(token));

    expect(response.status).toBe(401);
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("rejects a forged signature even with a trusted key id", async () => {
    const trusted = createSigningContext();
    const attacker = createSigningContext();
    vi.stubGlobal("fetch", trusted.certFetcher);
    const token = signFirebaseToken(attacker.privateKey, trusted.kid, { projectId: PROJECT });

    const response = await POST(request(token));

    expect(response.status).toBe(401);
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("refuses to verify when the browser configuration names a different project", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setConfig({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: "another-project" });
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);
    const token = signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: PROJECT });

    const response = await POST(request(token));

    expect(response.status).toBe(503);
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("refuses to verify when the server project is not configured", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setConfig({ FIREBASE_PROJECT_ID: undefined });
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);
    const token = signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: PROJECT });

    const response = await POST(request(token));

    expect(response.status).toBe(503);
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("keeps distinct Firebase UIDs in distinct sessions", async () => {
    const ctx = createSigningContext();
    vi.stubGlobal("fetch", ctx.certFetcher);

    const alphaResponse = await POST(request(signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: PROJECT, uid: "uid-alpha" })));
    const alpha = responseCookieValue(alphaResponse);

    const betaResponse = await POST(request(signFirebaseToken(ctx.privateKey, ctx.kid, { projectId: PROJECT, uid: "uid-beta" })));
    const beta = responseCookieValue(betaResponse);

    expect(alpha).not.toBe(beta);
    cookieJar.set(SESSION_COOKIE, { value: alpha });
    await expect(readSession()).resolves.toMatchObject({ uid: "uid-alpha" });
    cookieJar.set(SESSION_COOKIE, { value: beta });
    await expect(readSession()).resolves.toMatchObject({ uid: "uid-beta" });
  });

  it("rejects a request without a token", async () => {
    const response = await POST(request(""));
    expect(response.status).toBe(400);
  });
});
