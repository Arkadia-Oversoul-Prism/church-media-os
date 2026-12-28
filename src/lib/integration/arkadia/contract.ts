/**
 * Frozen boundaries for the Arkadia One product-integration contract.
 *
 * Source of truth: `Arkadia-Oversoul-Prism/Arkadia`,
 * `docs/architecture/ARKADIA-PRODUCT-INTEGRATION-CONTRACTS-02.md` §4 (authentication),
 * §5.1/§5.2 (identity and workspace discovery) and §5.4 (installation discovery).
 *
 * This module carries no authority. It only names the values both sides agreed to.
 */

/** Major version in the route. A mismatch is a hard failure, never a degraded success. */
export const ARKADIA_CONTRACT_VERSION = "1";

/** The identifier Arkadia stores for this product in its catalogue (§5.4). */
export const ARKADIA_PRODUCT_ID = "church-media-os";

/** Versioned platform namespace served by the Arkadia application. */
export const ARKADIA_PLATFORM_PATH = "/api/platform/v1";

export const ARKADIA_CONTRACT_VERSION_HEADER = "X-Arkadia-Contract-Version";
export const ARKADIA_REQUEST_ID_HEADER = "X-Request-Id";

/**
 * CONTRACT-02 §6 fixes exactly one failure shape for every `/api/platform/v1`
 * failure: `{"error": {"code", "message", "request_id"}}`. These are the keys
 * the adapter reads, declared here so the dependency on the platform's envelope
 * is stated rather than implied by the parser's control flow. Reading a path the
 * platform does not serve is what made this adapter unable to see the platform's
 * machine code at all.
 */
export const ARKADIA_ERROR_ENVELOPE_PATH = ["error", "code"] as const;
export const ARKADIA_ERROR_REQUEST_ID_PATH = ["error", "request_id"] as const;

/**
 * Discovery fans out one installation read per organisation workspace. A caller
 * with a pathological membership count must not turn a page load into an
 * unbounded number of platform requests.
 */
export const ARKADIA_MAX_WORKSPACES = 25;

export const ARKADIA_REQUEST_TIMEOUT_MS = 4_000;

/** A discovery payload is small. Anything larger is not a response we understand. */
export const ARKADIA_MAX_RESPONSE_BYTES = 256 * 1024;

export const ARKADIA_INSTALLATION_STATES = ["ENABLED", "SUSPENDED", "REVOKED"] as const;

export type ArkadiaInstallationState = (typeof ARKADIA_INSTALLATION_STATES)[number];

/** Workspace lifecycle values the platform may report. */
export const ARKADIA_WORKSPACE_LIFECYCLES = ["ACTIVE", "SUSPENDED"] as const;

export type ArkadiaWorkspaceLifecycle = (typeof ARKADIA_WORKSPACE_LIFECYCLES)[number];
