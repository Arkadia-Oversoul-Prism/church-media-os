import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARKADIA_FAILURE_HTTP_STATUS } from "@/lib/integration/arkadia/failures";
import {
  NON_ANSWERING_AVAILABILITY,
  describeDiscovery,
  describeHealth,
  describeMissingIdentity,
  describeTokenFailure,
  readDiscovery,
  type PanelState,
} from "@/lib/integration/arkadia/panel";

/**
 * The invariant under test (CONTRACT-02 §8.7): a discovery that could not be
 * answered must never render as "not connected". These assertions exist so that
 * a future refactor cannot quietly collapse "unknown" into "no".
 */
const NEGATIVE_CONNECTION_CLAIM = /not\s+(connected|installed|linked|enabled)/i;

const SURFACE_CODES = ["TOKEN_REQUIRED", "TOKEN_INVALID", "PRODUCT_MEMBERSHIP_REQUIRED"] as const;

function validPayload(overrides: { integrated?: boolean; truncated?: boolean; workspaces?: number } = {}) {
  const count = overrides.workspaces ?? 1;
  return {
    integration: {
      contract_version: "1",
      identity: {
        subject_ref: "firebase:uid-one",
        provider: "firebase",
        email: "person@example.com",
        email_verified: true,
      },
      product: {
        product_id: "church-media-os",
        membership_id: "mem-1",
        role: "ADMIN",
        institution_id: "inst-1",
        institution_name: "Rhema Chapel",
      },
      workspaces: Array.from({ length: count }, (_, index) => ({
        workspace_id: `ws-${index}`,
        workspace_type: "ORGANISATION",
        display_name: `Workspace ${index}`,
        lifecycle: "ACTIVE",
        caller_role: "OWNER",
        caller_status: "ACTIVE",
        installation: { installation_id: `inst-${index}`, state: "ENABLED" },
        integrated: overrides.integrated ?? true,
      })),
      truncated: overrides.truncated ?? false,
      request_id: "req-1",
    },
  };
}

function stateText(state: PanelState): string {
  const parts = [state.headline, state.detail];
  if ("code" in state) parts.push(state.code);
  return parts.join(" ");
}

describe("describeDiscovery — positive answers", () => {
  it("renders a READY panel with the mapped workspaces", () => {
    const state = describeDiscovery({ transport: "response", status: 200, body: validPayload() });

    expect(state.availability).toBe("READY");
    if (state.availability !== "READY") return;
    expect(state.integratedCount).toBe(1);
    expect(state.discovery.subjectRef).toBe("firebase:uid-one");
    expect(state.discovery.productRole).toBe("ADMIN");
    expect(state.discovery.workspaces[0]).toEqual({
      workspaceId: "ws-0",
      displayName: "Workspace 0",
      workspaceType: "ORGANISATION",
      lifecycle: "ACTIVE",
      callerRole: "OWNER",
      callerStatus: "ACTIVE",
      installationState: "ENABLED",
      integrated: true,
    });
  });

  it("surfaces truncation instead of silently dropping workspaces", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 200,
      body: validPayload({ truncated: true }),
    });
    expect(state.availability).toBe("READY");
    if (state.availability !== "READY") return;
    expect(state.discovery.truncated).toBe(true);
  });

  it("reports a zero-integrated answer as a fact, not as an outage", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 200,
      body: validPayload({ integrated: false }),
    });

    expect(state.availability).toBe("READY");
    if (state.availability !== "READY") return;
    expect(state.integratedCount).toBe(0);
    // A successful answer may state a negative fact; what it may not do is invent one.
    expect(state.detail).toContain("Discovery succeeded");
  });
});

describe("describeDiscovery — an unanswered call is never a negative answer", () => {
  it("reports PLATFORM_UNAVAILABLE as unavailable, never as 'not connected'", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 503,
      body: { error: { code: "PLATFORM_UNAVAILABLE", message: "…", request_id: "req-9" } },
    });

    expect(state.availability).toBe("UNAVAILABLE");
    expect(stateText(state)).not.toMatch(NEGATIVE_CONNECTION_CLAIM);
    if (state.availability !== "UNAVAILABLE") return;
    expect(state.code).toBe("PLATFORM_UNAVAILABLE");
    expect(state.requestId).toBe("req-9");
  });

  it("reports a transport failure as PLATFORM_UNREACHABLE", () => {
    const state = describeDiscovery({ transport: "error" });
    expect(state.availability).toBe("UNAVAILABLE");
    if (state.availability !== "UNAVAILABLE") return;
    expect(state.code).toBe("PLATFORM_UNREACHABLE");
    expect(stateText(state)).not.toMatch(NEGATIVE_CONNECTION_CLAIM);
  });

  it("fails closed on an unrecognised error code", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 500,
      body: { error: { code: "SOMETHING_NEW" } },
    });
    expect(state.availability).toBe("UNAVAILABLE");
    if (state.availability !== "UNAVAILABLE") return;
    expect(state.code).toBe("SOMETHING_NEW");
  });

  it("refuses a non-200 response even when the body looks like a success", () => {
    const state = describeDiscovery({ transport: "response", status: 500, body: validPayload() });
    expect(state.availability).toBe("UNAVAILABLE");
  });

  it("reports a partially-understood payload as malformed rather than inventing defaults", () => {
    const payload = validPayload();
    delete (payload.integration.product as { institution_name?: string }).institution_name;
    const state = describeDiscovery({ transport: "response", status: 200, body: payload });

    expect(state.availability).toBe("UNAVAILABLE");
    if (state.availability !== "UNAVAILABLE") return;
    expect(state.code).toBe("PLATFORM_MALFORMED_RESPONSE");
  });

  it("treats every failure code in the platform vocabulary as non-READY", () => {
    // Derived from the failure module rather than restated, so a new code is judged here too.
    const codes = [...Object.keys(ARKADIA_FAILURE_HTTP_STATUS), ...SURFACE_CODES];
    expect(codes.length).toBeGreaterThan(SURFACE_CODES.length);

    for (const code of codes) {
      const state = describeDiscovery({ transport: "response", status: 500, body: { error: { code } } });
      expect(state.availability, `${code} must not be READY`).not.toBe("READY");
      if (NON_ANSWERING_AVAILABILITY.includes(state.availability)) {
        expect(stateText(state), `${code} must not claim a negative connection state`).not.toMatch(
          NEGATIVE_CONNECTION_CLAIM,
        );
      }
    }
  });
});

describe("describeDiscovery — authorization answers stay distinct from outages", () => {
  it("reports an expired token as UNAUTHENTICATED", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 401,
      body: { error: { code: "TOKEN_INVALID" } },
    });
    expect(state.availability).toBe("UNAUTHENTICATED");
    if (state.availability !== "UNAUTHENTICATED") return;
    expect(state.detail).toMatch(/sign in again/i);
  });

  it("reports a missing product membership as DENIED", () => {
    const state = describeDiscovery({
      transport: "response",
      status: 403,
      body: { error: { code: "PRODUCT_MEMBERSHIP_REQUIRED" } },
    });
    expect(state.availability).toBe("DENIED");
    if (state.availability !== "DENIED") return;
    expect(state.detail).toMatch(/Church Media OS membership/);
  });
});

describe("identity preconditions", () => {
  it("explains demonstration mode without claiming a connection state", () => {
    const state = describeMissingIdentity("DEMO_SESSION");
    expect(state.availability).toBe("NO_IDENTITY");
    expect(stateText(state)).not.toMatch(NEGATIVE_CONNECTION_CLAIM);
  });

  it("explains a missing browser configuration", () => {
    const state = describeMissingIdentity("NO_CLIENT_CONFIG");
    expect(state.availability).toBe("NO_IDENTITY");
    expect(stateText(state)).not.toMatch(NEGATIVE_CONNECTION_CLAIM);
  });

  it("treats an unreadable token as an authentication problem, not an outage", () => {
    expect(describeTokenFailure().availability).toBe("UNAUTHENTICATED");
  });
});

describe("readDiscovery validation", () => {
  it("rejects a workspace with an unknown installation shape", () => {
    const payload = validPayload();
    (payload.integration.workspaces[0] as { installation?: unknown }).installation = { state: "ENABLED" };
    expect(readDiscovery(payload)).toBeNull();
  });

  it("rejects a workspace type outside the contract", () => {
    const payload = validPayload();
    (payload.integration.workspaces[0] as { workspace_type?: string }).workspace_type = "TEAM";
    expect(readDiscovery(payload)).toBeNull();
  });

  it("accepts a personal workspace with no installation", () => {
    const payload = validPayload();
    Object.assign(payload.integration.workspaces[0], {
      workspace_type: "PERSONAL",
      installation: null,
      integrated: false,
    });
    const parsed = readDiscovery(payload);
    expect(parsed?.workspaces[0].installationState).toBeNull();
  });
});

describe("describeHealth", () => {
  it("reports configuration without claiming reachability", () => {
    const state = describeHealth({
      transport: "response",
      status: 200,
      body: {
        integration: "arkadia-one",
        product_id: "church-media-os",
        consumed_contract_version: "1",
        configured: true,
        platform_origin: "https://arkadia.example",
        status: "CONFIGURED",
      },
    });
    expect(state).toEqual({
      kind: "reported",
      configured: true,
      status: "CONFIGURED",
      contractVersion: "1",
      platformOrigin: "https://arkadia.example",
    });
  });

  it("stays unreported when the health route cannot be read", () => {
    expect(describeHealth({ transport: "error" })).toEqual({ kind: "unreported" });
    expect(describeHealth({ transport: "response", status: 200, body: { unexpected: true } })).toEqual({
      kind: "unreported",
    });
  });
});

describe("the panel is wired to the real surface", () => {
  const root = path.resolve(__dirname, "../..");
  const component = readFileSync(
    path.join(root, "src/components/integration/arkadia-integration-panel.tsx"),
    "utf8",
  );
  const settings = readFileSync(path.join(root, "src/app/(app)/settings/page.tsx"), "utf8");

  it("sends the caller's ID token to the discovery route", () => {
    expect(component).toContain("/api/integration/arkadia/discovery");
    expect(component).toMatch(/Authorization:\s*`Bearer \$\{token\}`/);
  });

  it("never logs the token", () => {
    expect(component).not.toMatch(/console\.(log|info|debug|warn|error)/);
  });

  it("delegates state derivation to the pure module rather than re-deriving it in JSX", () => {
    expect(component).toContain("describeDiscovery");
    expect(component).toContain("describeHealth");
  });

  it("mounts the panel on the settings page under its own tab", () => {
    expect(settings).toContain('{ key: "arkadia", label: "Arkadia" }');
    expect(settings).toContain("<ArkadiaIntegrationPanel");
    expect(settings).toMatch(/sessionKind=\{isDemoIdentity \? "demo" : "firebase"\}/);
  });
});
