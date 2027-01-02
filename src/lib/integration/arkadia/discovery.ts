/**
 * Read-only Arkadia discovery for Church Media OS.
 *
 * Contract §8 responsibilities 1–4 and 9 are implemented here:
 *   1/2. the caller's verified identity token is forwarded, never browser-supplied authority;
 *   3.   the caller's workspace membership and product installation are resolved server-side;
 *   4.   product membership is resolved independently, in the product's own database.
 *
 * Nothing is written, nothing is mapped, and no product domain record is read or
 * shared: this slice answers "who is this, which Arkadia workspaces may they see,
 * and is Church Media OS installed there". Tenant mapping (§5.5) is a separate
 * controlled write and is deliberately absent.
 */
import {
  ARKADIA_CONTRACT_VERSION,
  ARKADIA_INSTALLATION_STATES,
  ARKADIA_MAX_WORKSPACES,
  ARKADIA_PRODUCT_ID,
  type ArkadiaInstallationState,
} from "./contract";
import type {
  ArkadiaPlatformClient,
  ArkadiaWorkspaceMembership,
  ArkadiaWorkspaceType,
} from "./client";
import type { ArkadiaFailureCode, ArkadiaResult } from "./failures";

/** Product-side failure codes, distinct from platform failures so operators can tell them apart. */
export type IntegrationSurfaceCode = "TOKEN_REQUIRED" | "TOKEN_INVALID" | "PRODUCT_MEMBERSHIP_REQUIRED";

export type IntegrationFailure = {
  ok: false;
  code: ArkadiaFailureCode | IntegrationSurfaceCode;
  status: number;
  request_id: string | null;
};

export type ProductMembership = {
  membership_id: string;
  role: string;
  institution_id: string;
  institution_name: string;
};

export type DiscoveredWorkspace = {
  workspace_id: string;
  workspace_type: ArkadiaWorkspaceType;
  display_name: string;
  lifecycle: string;
  caller_role: string;
  caller_status: string;
  installation: { installation_id: string; state: ArkadiaInstallationState } | null;
  /**
   * True only when the workspace is active, the caller's membership is active and
   * this product is installed and enabled there. A product must not widen access
   * on a partial predicate (§9).
   */
  integrated: boolean;
};

export type ArkadiaDiscovery = {
  contract_version: string;
  identity: {
    subject_ref: string;
    provider: string;
    email: string | null;
    email_verified: boolean;
  };
  product: {
    product_id: string;
    membership_id: string;
    role: string;
    institution_id: string;
    institution_name: string;
  };
  workspaces: DiscoveredWorkspace[];
  /** True when the platform returned more organisation workspaces than discovery reads. */
  truncated: boolean;
  request_id: string | null;
};

export type DiscoveryDependencies = {
  client: ArkadiaPlatformClient;
  verifyToken: (token: string) => Promise<{ uid: string } | null>;
  findProductMembership: (firebaseUid: string) => Promise<ProductMembership | null>;
};

export type DiscoveryOutcome = { ok: true; data: ArkadiaDiscovery } | IntegrationFailure;

const PLATFORM_SURFACE_STATUS: Record<ArkadiaFailureCode, number> = {
  PLATFORM_NOT_CONFIGURED: 503,
  PLATFORM_UNAUTHORIZED: 401,
  PLATFORM_FORBIDDEN: 403,
  PLATFORM_NOT_FOUND: 404,
  PLATFORM_CONFLICT: 409,
  PLATFORM_INVALID: 422,
  PLATFORM_REJECTED: 502,
  PLATFORM_RATE_LIMITED: 429,
  PLATFORM_UNAVAILABLE: 503,
  PLATFORM_INCOMPATIBLE_VERSION: 502,
  PLATFORM_MALFORMED_RESPONSE: 502,
  PLATFORM_TIMEOUT: 504,
  PLATFORM_UNREACHABLE: 503,
};

function installationState(value: string): ArkadiaInstallationState | null {
  return (ARKADIA_INSTALLATION_STATES as readonly string[]).includes(value)
    ? (value as ArkadiaInstallationState)
    : null;
}

function surfaceFailure(code: IntegrationSurfaceCode, status: number): IntegrationFailure {
  return { ok: false, code, status, request_id: null };
}

function platformSurfaceFailure(
  failure: Extract<ArkadiaResult<unknown>, { ok: false }>,
): IntegrationFailure {
  return {
    ok: false,
    code: failure.code,
    status: PLATFORM_SURFACE_STATUS[failure.code],
    request_id: failure.request_id,
  };
}

async function describe(
  workspace: ArkadiaWorkspaceMembership,
  token: string,
  client: ArkadiaPlatformClient,
): Promise<{ ok: true; data: DiscoveredWorkspace } | IntegrationFailure> {
  const installation = await client.getInstallation(token, workspace.workspace_id, ARKADIA_PRODUCT_ID);
  // An outage must not read as "not installed": the client maps a genuine 404 to
  // a successful `null`, so anything still failing here is a real failure.
  if (!installation.ok) return platformSurfaceFailure(installation);

  const state = installation.data ? installationState(installation.data.state) : null;
  if (installation.data && state === null) {
    return platformSurfaceFailure({
      ok: false,
      code: "PLATFORM_MALFORMED_RESPONSE",
      status: 200,
      platform_code: null,
      request_id: installation.request_id,
    });
  }

  return {
    ok: true,
    data: {
      workspace_id: workspace.workspace_id,
      workspace_type: workspace.workspace_type,
      display_name: workspace.display_name,
      lifecycle: workspace.lifecycle,
      caller_role: workspace.caller_role,
      caller_status: workspace.caller_status,
      installation: installation.data && state
        ? { installation_id: installation.data.installation_id, state }
        : null,
      integrated:
        workspace.lifecycle === "ACTIVE" && workspace.caller_status === "ACTIVE" && state === "ENABLED",
    },
  };
}

export async function discover(
  deps: DiscoveryDependencies,
  token: string | null,
): Promise<DiscoveryOutcome> {
  if (!token) return surfaceFailure("TOKEN_REQUIRED", 401);

  const identityToken = await deps.verifyToken(token);
  if (!identityToken) return surfaceFailure("TOKEN_INVALID", 401);

  // Product authorization is resolved before any platform call, so a caller with
  // a valid Arkadia token but no Church Media OS membership cannot even learn
  // which workspaces the platform would list.
  const membership = await deps.findProductMembership(identityToken.uid);
  if (!membership) return surfaceFailure("PRODUCT_MEMBERSHIP_REQUIRED", 403);

  const identity = await deps.client.getIdentity(token);
  if (!identity.ok) return platformSurfaceFailure(identity);

  const workspaces = await deps.client.listWorkspaces(token);
  if (!workspaces.ok) return platformSurfaceFailure(workspaces);

  const organisationWorkspaces = workspaces.data.filter((item) => item.workspace_type === "ORGANISATION");
  const truncated = organisationWorkspaces.length > ARKADIA_MAX_WORKSPACES;
  const discovered: DiscoveredWorkspace[] = [];

  for (const workspace of organisationWorkspaces.slice(0, ARKADIA_MAX_WORKSPACES)) {
    const described = await describe(workspace, token, deps.client);
    if (!described.ok) return described;
    discovered.push(described.data);
  }

  // Personal workspaces are surfaced for completeness with no installation: a
  // product cannot be installed to a personal workspace under CONTRACT-02 §5.4.
  // A workspace whose type the platform did not declare lands here too, reported
  // as `UNKNOWN` rather than relabelled `PERSONAL`: the installation read is the
  // only installation-bearing path, and an unagreed type must not reach it.
  for (const workspace of workspaces.data) {
    if (workspace.workspace_type === "ORGANISATION") continue;
    discovered.push({
      workspace_id: workspace.workspace_id,
      workspace_type: workspace.workspace_type,
      display_name: workspace.display_name,
      lifecycle: workspace.lifecycle,
      caller_role: workspace.caller_role,
      caller_status: workspace.caller_status,
      installation: null,
      integrated: false,
    });
  }

  return {
    ok: true,
    data: {
      contract_version: ARKADIA_CONTRACT_VERSION,
      identity: {
        subject_ref: identity.data.subject_ref,
        provider: identity.data.provider,
        email: identity.data.email,
        email_verified: identity.data.email_verified,
      },
      product: {
        product_id: ARKADIA_PRODUCT_ID,
        membership_id: membership.membership_id,
        role: membership.role,
        institution_id: membership.institution_id,
        institution_name: membership.institution_name,
      },
      workspaces: discovered,
      truncated,
      request_id: identity.request_id ?? workspaces.request_id,
    },
  };
}
