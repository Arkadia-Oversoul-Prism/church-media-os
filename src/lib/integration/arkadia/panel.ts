/**
 * Display model for the read-only Arkadia panel (CONTRACT-02 §8.7, §8.10).
 *
 * The panel's only job is to report what the platform answered, so the mapping
 * from a transport outcome to a user-visible state lives here as a pure function
 * rather than inside JSX. The invariant it exists to enforce:
 *
 *   a failed discovery means "we could not ask",
 *   never "this workspace is not connected".
 *
 * Collapsing those two would let an outage read as a negative answer — the exact
 * dangerous direction for a surface whose purpose is to report integration state.
 */

export type PanelAvailability = "NO_IDENTITY" | "UNAVAILABLE" | "UNAUTHENTICATED" | "DENIED" | "READY";

export type PanelWorkspace = {
  workspaceId: string;
  displayName: string;
  workspaceType: "PERSONAL" | "ORGANISATION";
  lifecycle: string;
  callerRole: string;
  callerStatus: string;
  installationState: string | null;
  integrated: boolean;
};

export type PanelDiscovery = {
  contractVersion: string;
  subjectRef: string;
  provider: string;
  email: string | null;
  emailVerified: boolean;
  productId: string;
  productRole: string;
  institutionName: string;
  workspaces: PanelWorkspace[];
  truncated: boolean;
  requestId: string | null;
};

export type PanelState =
  | {
      availability: "NO_IDENTITY";
      reason: "DEMO_SESSION" | "NO_CLIENT_CONFIG" | "NO_SESSION";
      headline: string;
      detail: string;
    }
  | { availability: "UNAVAILABLE"; code: string; headline: string; detail: string; requestId: string | null }
  | { availability: "UNAUTHENTICATED"; code: string; headline: string; detail: string }
  | { availability: "DENIED"; code: string; headline: string; detail: string }
  | {
      availability: "READY";
      discovery: PanelDiscovery;
      integratedCount: number;
      headline: string;
      detail: string;
    };

export type HealthState =
  | { kind: "reported"; configured: boolean; status: string; contractVersion: string; platformOrigin: string | null }
  | { kind: "unreported" };

/** A fetch outcome, reduced to the two things the mapping needs. */
export type TransportOutcome = { transport: "response"; status: number; body: unknown } | { transport: "error" };

/**
 * Codes that mean the platform could not answer. Everything unrecognised is also
 * treated this way: an unknown failure must never be read as a successful answer.
 */
const UNAVAILABLE_CODES = new Set<string>([
  "PLATFORM_NOT_CONFIGURED",
  "PLATFORM_REJECTED",
  "PLATFORM_RATE_LIMITED",
  "PLATFORM_UNAVAILABLE",
  "PLATFORM_INCOMPATIBLE_VERSION",
  "PLATFORM_MALFORMED_RESPONSE",
  "PLATFORM_TIMEOUT",
  "PLATFORM_UNREACHABLE",
]);

const UNAUTHENTICATED_CODES = new Set<string>(["TOKEN_REQUIRED", "TOKEN_INVALID", "PLATFORM_UNAUTHORIZED"]);

const DENIED_CODES = new Set<string>(["PRODUCT_MEMBERSHIP_REQUIRED", "PLATFORM_FORBIDDEN"]);

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function installation(value: unknown): { installationId: string; state: string } | null | undefined {
  if (value === null) return null;
  const raw = record(value);
  if (!raw) return undefined;
  const installationId = text(raw.installation_id);
  const state = text(raw.state);
  return installationId && state ? { installationId, state } : undefined;
}

function workspace(value: unknown): PanelWorkspace | null {
  const raw = record(value);
  if (!raw) return null;
  const workspaceId = text(raw.workspace_id);
  const displayName = text(raw.display_name);
  const lifecycle = text(raw.lifecycle);
  const callerRole = text(raw.caller_role);
  const callerStatus = text(raw.caller_status);
  const type = raw.workspace_type === "PERSONAL" || raw.workspace_type === "ORGANISATION" ? raw.workspace_type : null;
  const installed = installation(raw.installation);
  if (!workspaceId || !displayName || !lifecycle || !callerRole || !callerStatus || !type || installed === undefined) {
    return null;
  }
  return {
    workspaceId,
    displayName,
    workspaceType: type,
    lifecycle,
    callerRole,
    callerStatus,
    installationState: installed ? installed.state : null,
    integrated: raw.integrated === true,
  };
}

/**
 * Validate an external discovery payload. Returns null for anything that does not
 * carry the fields this panel renders: a partially-understood payload is reported
 * as malformed rather than rendered with invented defaults.
 */
export function readDiscovery(body: unknown): PanelDiscovery | null {
  const root = record(body);
  const integration = root ? record(root.integration) : null;
  if (!integration) return null;

  const contractVersion = text(integration.contract_version);
  const identity = record(integration.identity);
  const product = record(integration.product);
  if (!contractVersion || !identity || !product || !Array.isArray(integration.workspaces)) return null;

  const subjectRef = text(identity.subject_ref);
  const provider = text(identity.provider);
  const productId = text(product.product_id);
  const productRole = text(product.role);
  const institutionName = text(product.institution_name);
  if (!subjectRef || !provider || !productId || !productRole || !institutionName) return null;

  const workspaces: PanelWorkspace[] = [];
  for (const entry of integration.workspaces) {
    const parsed = workspace(entry);
    if (!parsed) return null;
    workspaces.push(parsed);
  }

  return {
    contractVersion,
    subjectRef,
    provider,
    email: text(identity.email),
    emailVerified: identity.email_verified === true,
    productId,
    productRole,
    institutionName,
    workspaces,
    truncated: integration.truncated === true,
    requestId: text(integration.request_id),
  };
}

function errorCode(body: unknown): string | null {
  const root = record(body);
  const error = root ? record(root.error) : null;
  return error ? text(error.code) : null;
}

function errorRequestId(body: unknown): string | null {
  const root = record(body);
  const error = root ? record(root.error) : null;
  return error ? text(error.request_id) : null;
}

const UNAVAILABLE_DETAIL: Record<string, string> = {
  PLATFORM_NOT_CONFIGURED: "Arkadia integration is not configured for this deployment.",
  PLATFORM_RATE_LIMITED: "Arkadia is rate limiting this deployment. Try again shortly.",
  PLATFORM_INCOMPATIBLE_VERSION: "This deployment and Arkadia do not agree on the integration contract version.",
  PLATFORM_TIMEOUT: "Arkadia did not answer in time.",
  PLATFORM_UNREACHABLE: "Arkadia could not be reached from this deployment.",
};

function unavailable(code: string, requestId: string | null): PanelState {
  return {
    availability: "UNAVAILABLE",
    code,
    headline: "Arkadia is unavailable",
    // States what is unknown. It must not read as a negative answer about the tenant.
    detail: UNAVAILABLE_DETAIL[code] ?? "Arkadia could not answer, so no connection state is being reported.",
    requestId,
  };
}

export function describeMissingIdentity(reason: "DEMO_SESSION" | "NO_CLIENT_CONFIG" | "NO_SESSION"): PanelState {
  if (reason === "DEMO_SESSION") {
    return {
      availability: "NO_IDENTITY",
      reason,
      headline: "Not available in demonstration mode",
      detail:
        "A demonstration session has no Arkadia identity token, so workspace discovery cannot be attempted. Sign in with an Arkadia account to see your workspaces.",
    };
  }
  if (reason === "NO_CLIENT_CONFIG") {
    return {
      availability: "NO_IDENTITY",
      reason,
      headline: "Identity configuration is incomplete",
      detail:
        "This deployment has no browser Firebase configuration, so an Arkadia identity token cannot be obtained. No connection state is being reported.",
    };
  }
  return {
    availability: "NO_IDENTITY",
    reason,
    headline: "No Arkadia session in this browser",
    detail:
      "The browser holds no signed-in Arkadia identity, so discovery cannot be attempted. Sign in again to read your workspaces.",
  };
}

/** The identity token exists but could not be read; that is not an authorization answer. */
export function describeTokenFailure(): PanelState {
  return {
    availability: "UNAUTHENTICATED",
    code: "TOKEN_UNAVAILABLE",
    headline: "Your Arkadia session could not be read",
    detail: "The browser could not produce an identity token. Sign in again to read your Arkadia workspaces.",
  };
}

export function describeDiscovery(outcome: TransportOutcome): PanelState {
  if (outcome.transport === "error") return unavailable("PLATFORM_UNREACHABLE", null);

  const code = errorCode(outcome.body);
  if (code) {
    if (UNAUTHENTICATED_CODES.has(code)) {
      return {
        availability: "UNAUTHENTICATED",
        code,
        headline: "Your Arkadia sign-in has expired",
        detail: "Sign in again to read your Arkadia workspaces.",
      };
    }
    if (DENIED_CODES.has(code)) {
      return {
        availability: "DENIED",
        code,
        headline: "This account is not authorised for Arkadia discovery",
        detail:
          code === "PRODUCT_MEMBERSHIP_REQUIRED"
            ? "Arkadia recognises your identity, but this account has no active Church Media OS membership."
            : "Arkadia denied the request for this account.",
      };
    }
    if (UNAVAILABLE_CODES.has(code)) return unavailable(code, errorRequestId(outcome.body));
    // Includes every unrecognised code: fail closed, never READY.
    return unavailable(code, errorRequestId(outcome.body));
  }

  const discovery = readDiscovery(outcome.body);
  if (!discovery || outcome.status !== 200) return unavailable("PLATFORM_MALFORMED_RESPONSE", null);

  const integratedCount = discovery.workspaces.filter((entry) => entry.integrated).length;
  if (integratedCount > 0) {
    return {
      availability: "READY",
      discovery,
      integratedCount,
      headline: "Connected to Arkadia",
      detail: `${integratedCount} of ${discovery.workspaces.length} workspace${discovery.workspaces.length === 1 ? "" : "s"} has Church Media OS installed and enabled.`,
    };
  }

  // A positive answer with a zero count is a fact, not an outage. It says what the
  // platform reported and does not claim the tenant is unconnected.
  return {
    availability: "READY",
    discovery,
    integratedCount: 0,
    headline: "Arkadia answered: no workspace has this product enabled",
    detail: `Discovery succeeded and returned ${discovery.workspaces.length} workspace${discovery.workspaces.length === 1 ? "" : "s"}, none of which has Church Media OS installed and enabled.`,
  };
}

/** Operator configuration readout (CONTRACT-02 §8.10). Reports configuration only. */
export function describeHealth(outcome: TransportOutcome): HealthState {
  if (outcome.transport === "error") return { kind: "unreported" };
  const root = record(outcome.body);
  const integration = root ? record(root.integration) : null;
  const status = root ? text(root.status) : null;
  const contractVersion = root ? text(root.consumed_contract_version) : null;
  if (!root || !status || !contractVersion) return { kind: "unreported" };
  // The health route returns the product id as a string under `integration`.
  if (typeof root.integration !== "string" && !integration) return { kind: "unreported" };
  return {
    kind: "reported",
    configured: root.configured === true,
    status,
    contractVersion,
    platformOrigin: text(root.platform_origin),
  };
}

/** Availability values that must never carry a negative connection claim. */
export const NON_ANSWERING_AVAILABILITY: PanelAvailability[] = ["NO_IDENTITY", "UNAVAILABLE"];
