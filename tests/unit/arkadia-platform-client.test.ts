import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { ArkadiaPlatformClient, normaliseBaseUrl } from "@/lib/integration/arkadia/client";
import {
  ARKADIA_ERROR_ENVELOPE_PATH,
  ARKADIA_ERROR_REQUEST_ID_PATH,
} from "@/lib/integration/arkadia/contract";
import { discover, type DiscoveryDependencies } from "@/lib/integration/arkadia/discovery";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";
import { signFirebaseToken } from "../helpers/firebase";

/**
 * These tests drive the adapter over real HTTP against a real server. Fetch is
 * never replaced, so the transport, the timeout, the redirect policy and the
 * header set are all exercised as they run in production.
 */

const PROJECT_ID = "church-media-os";
const TOKEN = "header.payload.signature";
const PLATFORM = "/api/platform/v1";

type RecordedRequest = { path: string; headers: IncomingMessage["headers"] };

type Route = (res: ServerResponse, request: RecordedRequest) => void;

type Platform = {
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
};

async function startPlatform(routes: Record<string, Route>): Promise<Platform> {
  const requests: RecordedRequest[] = [];
  const server: Server = createServer((req, res) => {
    const recorded = { path: req.url ?? "", headers: req.headers };
    requests.push(recorded);
    const route = routes[recorded.path];
    if (!route) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ detail: { code: "WORKSPACE_NOT_FOUND", message: "not found" } }));
      return;
    }
    route(res, recorded);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const IDENTITY = {
  subject: { subject_ref: "firebase:uid-one", provider: "firebase", email: "a@example.com", email_verified: true },
  contract_version: "1",
};

function workspaces(items: unknown[]) {
  return { items, contract_version: "1" };
}

function organisationWorkspace(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    workspace_type: "ORGANISATION",
    display_name: id,
    lifecycle: "ACTIVE",
    created_at: 1,
    updated_at: 1,
    membership: { role: "MEMBER", status: "ACTIVE" },
    ...overrides,
  };
}

const open: Platform[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((platform) => platform.close()));
});

async function platform(routes: Record<string, Route>): Promise<Platform> {
  const started = await startPlatform(routes);
  open.push(started);
  return started;
}

function clientFor(baseUrl: string, timeoutMs?: number) {
  let sequence = 0;
  return new ArkadiaPlatformClient({
    baseUrl,
    timeoutMs,
    requestId: () => `test-request-${++sequence}`,
  });
}

describe("Arkadia platform client", () => {
  it("forwards the caller's token with the agreed contract header and its own request id", async () => {
    const server = await platform({ [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY) });

    const result = await clientFor(server.baseUrl).getIdentity(TOKEN);

    expect(result).toEqual({
      ok: true,
      request_id: "test-request-1",
      data: { subject_ref: "firebase:uid-one", provider: "firebase", email: "a@example.com", email_verified: true },
    });
    expect(server.requests[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(server.requests[0].headers["x-arkadia-contract-version"]).toBe("1");
    expect(server.requests[0].headers["x-request-id"]).toBe("test-request-1");
    expect(server.requests[0].headers.accept).toBe("application/json");
  });

  it.each([
    [401, "PLATFORM_UNAUTHORIZED"],
    [403, "PLATFORM_FORBIDDEN"],
    [409, "PLATFORM_CONFLICT"],
    [422, "PLATFORM_INVALID"],
    [429, "PLATFORM_RATE_LIMITED"],
    [500, "PLATFORM_UNAVAILABLE"],
    [503, "PLATFORM_UNAVAILABLE"],
    [418, "PLATFORM_REJECTED"],
  ])("maps platform status %s to %s without inventing data", async (status, code) => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, status, { detail: { code: "PLATFORM_SAID_NO", message: "no" } }),
    });

    const result = await clientFor(server.baseUrl).getIdentity(TOKEN);

    expect(result).toMatchObject({ ok: false, code, status, platform_code: "PLATFORM_SAID_NO" });
    expect(result.ok).toBe(false);
  });

  it("refuses a contract version it was not written against", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 200, { ...IDENTITY, contract_version: "2" }),
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_INCOMPATIBLE_VERSION",
    });
  });

  it("rejects a response that carries no contract version at all", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 200, { subject: IDENTITY.subject }),
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_MALFORMED_RESPONSE",
    });
  });

  it("rejects a non-JSON body rather than treating it as an empty success", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html>maintenance</html>");
      },
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_MALFORMED_RESPONSE",
    });
  });

  it("bounds the wait and reports a timeout", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => {
        setTimeout(() => json(res, 200, IDENTITY), 400);
      },
    });

    await expect(clientFor(server.baseUrl, 40).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_TIMEOUT",
      status: null,
    });
  });

  it("reports an unreachable platform instead of an empty result", async () => {
    const server = await platform({});
    const baseUrl = server.baseUrl;
    await server.close();
    open.splice(open.indexOf(server), 1);

    await expect(clientFor(baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_UNREACHABLE",
    });
  });

  it("does not follow a redirect, which would move the bearer token to another origin", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => {
        res.writeHead(302, { location: "https://example.invalid/elsewhere" });
        res.end();
      },
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_UNREACHABLE",
    });
  });

  it("reports 'not installed' for a 404 on the installation read", async () => {
    const server = await platform({});

    await expect(
      clientFor(server.baseUrl).getInstallation(TOKEN, "ws-1", "church-media-os"),
    ).resolves.toEqual({ ok: true, data: null, request_id: "test-request-1" });
  });

  it("never places the bearer token in a result object, on either path", async () => {
    const secret = "eyJhbGciOiJSUzI1NiJ9.SECRET-PAYLOAD.SECRET-SIGNATURE";
    const ok = await platform({ [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY) });
    const denied = await platform({ [`${PLATFORM}/me`]: (res) => json(res, 401, { detail: "no" }) });

    const success = await clientFor(ok.baseUrl).getIdentity(secret);
    const failure = await clientFor(denied.baseUrl).getIdentity(secret);

    expect(JSON.stringify(success)).not.toContain("SECRET-PAYLOAD");
    expect(JSON.stringify(failure)).not.toContain("SECRET-PAYLOAD");
  });

  it("reads the platform's §6 failure code and correlator, not a legacy detail path", async () => {
    // CONTRACT-02 §6: {"error": {"code", "message", "request_id"}}. The platform
    // serves exactly this, so the adapter must branch on error.code or it never
    // sees the machine code at all. No X-Request-Id header is sent here: the
    // correlator has to come from the body.
    const server = await platform({
      [`${PLATFORM}/me`]: (res) =>
        json(res, 409, {
          error: { code: "WORKSPACE_SUSPENDED", message: "suspended", request_id: "REQ-FROM-BODY" },
        }),
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_CONFLICT",
      status: 409,
      platform_code: "WORKSPACE_SUSPENDED",
      request_id: "REQ-FROM-BODY",
    });
  });

  it("still reads a legacy detail envelope, so a platform rollback degrades instead of losing the code", async () => {
    // The pre-§6 shape is not served any more. Reading it is a fallback that
    // keeps the machine code available if the platform ever rolls back; it must
    // not be the primary path (see the test above).
    const server = await platform({});

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_NOT_FOUND",
      platform_code: "WORKSPACE_NOT_FOUND",
    });
  });

  it("does not fabricate a platform code when the failure body carries neither shape", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 403, { message: "no machine code here" }),
    });

    await expect(clientFor(server.baseUrl).getIdentity(TOKEN)).resolves.toMatchObject({
      ok: false,
      code: "PLATFORM_FORBIDDEN",
      platform_code: null,
    });
  });

  it("declares the CONTRACT-02 §6 failure envelope it reads", () => {
    // Pinned so the declaration and the parser cannot drift apart. Whether the
    // platform actually serves this path is judged cross-repository by
    // Arkadia's `scripts/arkadia_adapter_conformance.py`, not by this test.
    expect(ARKADIA_ERROR_ENVELOPE_PATH).toEqual(["error", "code"]);
    expect(ARKADIA_ERROR_REQUEST_ID_PATH).toEqual(["error", "request_id"]);
  });

  it("normalises a configured origin without breaking the platform path", () => {
    expect(normaliseBaseUrl("https://arkadia.example//")).toBe("https://arkadia.example");
    expect(normaliseBaseUrl("  https://arkadia.example  ")).toBe("https://arkadia.example");
  });
});

describe("Arkadia discovery", () => {
  function dependencies(server: Platform, overrides: Partial<DiscoveryDependencies> = {}): DiscoveryDependencies {
    return {
      client: clientFor(server.baseUrl),
      verifyToken: async (token: string) => (token === TOKEN ? { uid: "uid-one" } : null),
      findProductMembership: async () => ({
        membership_id: "membership-1",
        role: "OWNER",
        institution_id: "institution-1",
        institution_name: "Calvary",
      }),
      ...overrides,
    };
  }

  it("surfaces eligibility only when workspace, membership and installation all agree", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY),
      [`${PLATFORM}/me/workspaces`]: (res) =>
        json(
          res,
          200,
          workspaces([
            organisationWorkspace("ws-enabled"),
            organisationWorkspace("ws-not-installed"),
            organisationWorkspace("ws-suspended-installation"),
            organisationWorkspace("ws-suspended-workspace", { lifecycle: "SUSPENDED" }),
            { id: "personal-1", workspace_type: "PERSONAL", display_name: "Mine", lifecycle: "ACTIVE",
              membership: { role: "OWNER", status: "ACTIVE" } },
          ]),
        ),
      [`${PLATFORM}/organisation-workspaces/ws-enabled/product-installations/church-media-os`]: (res) =>
        json(res, 200, { installation: { id: "inst-1", product_id: "church-media-os", state: "ENABLED" }, contract_version: "1" }),
      [`${PLATFORM}/organisation-workspaces/ws-suspended-installation/product-installations/church-media-os`]: (res) =>
        json(res, 200, { installation: { id: "inst-2", product_id: "church-media-os", state: "SUSPENDED" }, contract_version: "1" }),
      [`${PLATFORM}/organisation-workspaces/ws-suspended-workspace/product-installations/church-media-os`]: (res) =>
        json(res, 200, { installation: { id: "inst-3", product_id: "church-media-os", state: "ENABLED" }, contract_version: "1" }),
    });

    const outcome = await discover(dependencies(server), TOKEN);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const byId = Object.fromEntries(outcome.data.workspaces.map((item) => [item.workspace_id, item]));
    expect(byId["ws-enabled"].integrated).toBe(true);
    expect(byId["ws-enabled"].installation).toEqual({ installation_id: "inst-1", state: "ENABLED" });

    // A workspace with no installation row answers 404: that is "not installed",
    // not an outage, and it must not be treated as integrated.
    expect(byId["ws-not-installed"].installation).toBeNull();
    expect(byId["ws-not-installed"].integrated).toBe(false);

    expect(byId["ws-suspended-installation"].installation).toEqual({ installation_id: "inst-2", state: "SUSPENDED" });
    expect(byId["ws-suspended-installation"].integrated).toBe(false);

    expect(byId["ws-suspended-workspace"].installation).toEqual({ installation_id: "inst-3", state: "ENABLED" });
    expect(byId["ws-suspended-workspace"].integrated).toBe(false);

    expect(byId["personal-1"].installation).toBeNull();
    expect(byId["personal-1"].integrated).toBe(false);

    expect(outcome.data.product).toMatchObject({ product_id: "church-media-os", role: "OWNER", institution_id: "institution-1" });
  });

  it("refuses a caller with no Church Media OS membership before touching the platform", async () => {
    const server = await platform({});

    const outcome = await discover(dependencies(server, { findProductMembership: async () => null }), TOKEN);

    expect(outcome).toMatchObject({ ok: false, code: "PRODUCT_MEMBERSHIP_REQUIRED", status: 403 });
    expect(server.requests).toHaveLength(0);
  });

  it("refuses an unverifiable token before touching the platform", async () => {
    const server = await platform({});

    const outcome = await discover(dependencies(server), "not-a-token");

    expect(outcome).toMatchObject({ ok: false, code: "TOKEN_INVALID", status: 401 });
    expect(server.requests).toHaveLength(0);
  });

  it("refuses an absent token with a distinct code", async () => {
    const server = await platform({});

    await expect(discover(dependencies(server), null)).resolves.toMatchObject({
      ok: false,
      code: "TOKEN_REQUIRED",
      status: 401,
    });
  });

  it("fails the whole discovery when an installation read is an outage, never reporting 'not installed'", async () => {
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY),
      [`${PLATFORM}/me/workspaces`]: (res) => json(res, 200, workspaces([organisationWorkspace("ws-1")])),
      [`${PLATFORM}/organisation-workspaces/ws-1/product-installations/church-media-os`]: (res) =>
        json(res, 503, { detail: { code: "PLATFORM_UNAVAILABLE", message: "down" } }),
    });

    const outcome = await discover(dependencies(server), TOKEN);

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe("PLATFORM_UNAVAILABLE");
    expect(outcome.status).toBe(503);
    // The distinction that matters: this is not `{installation: null}`.
    expect(JSON.stringify(outcome)).not.toContain('"installation":null');
  });

  it("never promotes a workspace whose type the platform did not declare", async () => {
    // The platform would answer an installation read for any id it serves, so an
    // undeclared type must never reach that read: eligibility is inferred only
    // from a type the platform actually declared (CONTRACT-02 §9).
    const server = await platform({
      [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY),
      [`${PLATFORM}/me/workspaces`]: (res) =>
        json(
          res,
          200,
          workspaces([
            // No `workspace_type` at all.
            {
              id: "ws-undeclared",
              display_name: "Undeclared",
              lifecycle: "ACTIVE",
              membership: { role: "MEMBER", status: "ACTIVE" },
            },
            // A type neither side has agreed to (a future/foreign value).
            organisationWorkspace("ws-renamed", { workspace_type: "TEAM" }),
            // Control: a declared personal workspace stays personal.
            organisationWorkspace("ws-personal", { workspace_type: "PERSONAL" }),
          ]),
        ),
      [`${PLATFORM}/organisation-workspaces/ws-undeclared/product-installations/church-media-os`]: (res) =>
        json(res, 200, {
          installation: { id: "inst-undeclared", product_id: "church-media-os", state: "ENABLED" },
          contract_version: "1",
        }),
      [`${PLATFORM}/organisation-workspaces/ws-renamed/product-installations/church-media-os`]: (res) =>
        json(res, 200, {
          installation: { id: "inst-renamed", product_id: "church-media-os", state: "ENABLED" },
          contract_version: "1",
        }),
    });

    const outcome = await discover(dependencies(server), TOKEN);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const byId = Object.fromEntries(outcome.data.workspaces.map((item) => [item.workspace_id, item]));

    expect(byId["ws-undeclared"].integrated).toBe(false);
    expect(byId["ws-undeclared"].installation).toBeNull();
    expect(byId["ws-renamed"].integrated).toBe(false);
    expect(byId["ws-renamed"].installation).toBeNull();

    // The answer is reported, not invented: an unagreed type is surfaced as such.
    expect(byId["ws-undeclared"].workspace_type).toBe("UNKNOWN");
    expect(byId["ws-renamed"].workspace_type).toBe("UNKNOWN");

    // No installation read may be issued for a workspace whose type is undeclared.
    const reads = server.requests.map((request) => request.path);
    expect(reads.filter((path) => path.includes("ws-undeclared"))).toHaveLength(0);
    expect(reads.filter((path) => path.includes("ws-renamed"))).toHaveLength(0);

    expect(byId["ws-personal"].workspace_type).toBe("PERSONAL");
    expect(byId["ws-personal"].integrated).toBe(false);
  });

  it("announces truncation instead of silently dropping workspaces", async () => {
    const many = Array.from({ length: 26 }, (_, index) => organisationWorkspace(`ws-${index}`));
    const routes: Record<string, Route> = {
      [`${PLATFORM}/me`]: (res) => json(res, 200, IDENTITY),
      [`${PLATFORM}/me/workspaces`]: (res) => json(res, 200, workspaces(many)),
    };
    for (const workspace of many) {
      routes[`${PLATFORM}/organisation-workspaces/${workspace.id}/product-installations/church-media-os`] = (res) =>
        json(res, 200, { installation: { id: `inst-${workspace.id}`, product_id: "church-media-os", state: "ENABLED" }, contract_version: "1" });
    }
    const server = await platform(routes);

    const outcome = await discover(dependencies(server), TOKEN);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.data.truncated).toBe(true);
    expect(outcome.data.workspaces.filter((item) => item.workspace_type === "ORGANISATION")).toHaveLength(25);
  });
});

describe("Token verification used by discovery", () => {
  it("accepts only a token whose signature, audience and expiry verify", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const kid = randomUUID();
    const certificate = publicKey.export({ type: "spki", format: "pem" }).toString();
    const certFetcher = (async () =>
      new Response(JSON.stringify({ [kid]: certificate }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
      })) as typeof fetch;
    const now = Math.floor(Date.now() / 1000);

    const valid = signFirebaseToken(privateKey, kid, { projectId: PROJECT_ID, uid: "uid-one", now });
    await expect(verifyFirebaseIdToken(valid, PROJECT_ID, certFetcher, now)).resolves.toMatchObject({ uid: "uid-one" });

    const wrongAudience = signFirebaseToken(privateKey, kid, { projectId: "another-project", uid: "uid-one", now });
    await expect(verifyFirebaseIdToken(wrongAudience, PROJECT_ID, certFetcher, now)).resolves.toBeNull();

    await expect(verifyFirebaseIdToken(`${valid}tampered`, PROJECT_ID, certFetcher, now)).resolves.toBeNull();
  });
});
