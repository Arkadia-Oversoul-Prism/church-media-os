/**
 * Read-only Arkadia platform client.
 *
 * The client performs no writes. Every method returns `ArkadiaResult`: either a
 * shape-validated payload or a typed failure. There is deliberately no method
 * that swallows a failure, returns an empty list on error, or retries a request
 * that might have had an effect.
 *
 * Contract §4.3: the bearer token is used for exactly one outbound request and
 * is never persisted, logged or echoed into a result object.
 */
import {
  ARKADIA_CONTRACT_VERSION,
  ARKADIA_CONTRACT_VERSION_HEADER,
  ARKADIA_ERROR_ENVELOPE_PATH,
  ARKADIA_ERROR_REQUEST_ID_PATH,
  ARKADIA_MAX_RESPONSE_BYTES,
  ARKADIA_PLATFORM_PATH,
  ARKADIA_REQUEST_ID_HEADER,
  ARKADIA_REQUEST_TIMEOUT_MS,
} from "./contract";
import {
  platformFailure,
  type ArkadiaFailureCode,
  type ArkadiaResult,
} from "./failures";

export type ArkadiaPlatformClientOptions = {
  /** Absolute origin of the Arkadia deployment, without a trailing platform path. */
  baseUrl: string;
  timeoutMs?: number;
  /** Deterministic request-id source for tests; production uses `randomUUID`. */
  requestId?: () => string;
  fetcher?: typeof fetch;
};

export type ArkadiaClaimIdentity = {
  subject_ref: string;
  provider: string;
  email: string | null;
  email_verified: boolean;
};

/**
 * A workspace type the platform declared, or `UNKNOWN` when it declared one
 * neither side has agreed to. `UNKNOWN` is a reported answer, never a bucket to
 * reclassify: inferring ORGANISATION from an absent or foreign value would widen
 * the integration surface on a predicate the platform never made (§9).
 */
export type ArkadiaWorkspaceType = "PERSONAL" | "ORGANISATION" | "UNKNOWN";

export type ArkadiaWorkspaceMembership = {
  workspace_id: string;
  workspace_type: ArkadiaWorkspaceType;
  display_name: string;
  lifecycle: string;
  caller_role: string;
  caller_status: string;
};

export type ArkadiaInstallation = {
  installation_id: string;
  product_id: string;
  state: string;
};

type ErrorEnvelope = { code: string | null; requestId: string | null };

function defaultRequestId(): string {
  return `cmo-${globalThis.crypto.randomUUID()}`;
}

/** Normalise a configured origin so path joining cannot double or drop a separator. */
export function normaliseBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function statusToCode(status: number): ArkadiaFailureCode {
  switch (status) {
    case 401:
      return "PLATFORM_UNAUTHORIZED";
    case 403:
      return "PLATFORM_FORBIDDEN";
    case 404:
      return "PLATFORM_NOT_FOUND";
    case 409:
      return "PLATFORM_CONFLICT";
    case 422:
      return "PLATFORM_INVALID";
    case 429:
      return "PLATFORM_RATE_LIMITED";
    case 503:
      return "PLATFORM_UNAVAILABLE";
    default:
      if (status >= 500) return "PLATFORM_UNAVAILABLE";
      if (status >= 400) return "PLATFORM_REJECTED";
      return "PLATFORM_MALFORMED_RESPONSE";
  }
}

/** Walks a declared key path and returns the string it holds, or null. */
function readDeclaredPath(body: unknown, path: readonly string[]): string | null {
  let node: unknown = body;
  for (const key of path) {
    if (!node || typeof node !== "object") return null;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === "string" && node.length > 0 ? node : null;
}

/**
 * Reads the machine code and correlator from a failure body.
 *
 * The primary path is the one declared in `contract.ts` and served by the
 * platform (CONTRACT-02 §6). The FastAPI shapes this adapter was originally
 * written against (`detail` as a dict, or as a bare string) are still understood,
 * but only as a fallback: if the platform ever rolls back to them the failure
 * degrades to a status-derived code instead of losing the machine code entirely.
 */
function readErrorEnvelope(body: unknown): ErrorEnvelope {
  if (!body || typeof body !== "object") return { code: null, requestId: null };
  const code = readDeclaredPath(body, ARKADIA_ERROR_ENVELOPE_PATH);
  if (code !== null) {
    return { code, requestId: readDeclaredPath(body, ARKADIA_ERROR_REQUEST_ID_PATH) };
  }
  const detail = (body as { detail?: unknown }).detail;
  if (detail && typeof detail === "object") {
    const legacy = (detail as { code?: unknown }).code;
    if (typeof legacy === "string") return { code: legacy, requestId: null };
  }
  if (typeof detail === "string") return { code: detail, requestId: null };
  const bare = (body as { code?: unknown }).code;
  return { code: typeof bare === "string" ? bare : null, requestId: null };
}

async function readBoundedText(response: Response): Promise<string | null> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > ARKADIA_MAX_RESPONSE_BYTES) return null;
  const text = await response.text();
  if (text.length > ARKADIA_MAX_RESPONSE_BYTES) return null;
  return text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Reads a declared workspace type and reports anything else as unrecognised. */
function asWorkspaceType(value: unknown): ArkadiaWorkspaceType {
  return value === "PERSONAL" || value === "ORGANISATION" ? value : "UNKNOWN";
}

/**
 * Validates the contract envelope shared by every §5 response:
 * a JSON object carrying the version both sides agreed on.
 */
function parseEnvelope(raw: string): { value: Record<string, unknown> } | { failure: ArkadiaFailureCode } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { failure: "PLATFORM_MALFORMED_RESPONSE" };
  }
  if (!isRecord(parsed)) return { failure: "PLATFORM_MALFORMED_RESPONSE" };
  const version = asString(parsed.contract_version);
  if (version === null) return { failure: "PLATFORM_MALFORMED_RESPONSE" };
  if (version !== ARKADIA_CONTRACT_VERSION) return { failure: "PLATFORM_INCOMPATIBLE_VERSION" };
  return { value: parsed };
}

export class ArkadiaPlatformClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly requestId: () => string;
  private readonly fetcher: typeof fetch;

  constructor(options: ArkadiaPlatformClientOptions) {
    this.baseUrl = normaliseBaseUrl(options.baseUrl);
    this.timeoutMs = options.timeoutMs ?? ARKADIA_REQUEST_TIMEOUT_MS;
    this.requestId = options.requestId ?? defaultRequestId;
    this.fetcher = options.fetcher ?? fetch;
  }

  /** True when the deployment origin is present, without performing any request. */
  get configured(): boolean {
    return this.baseUrl.length > 0;
  }

  private async getJson(token: string, path: string): Promise<ArkadiaResult<Record<string, unknown>>> {
    if (!this.configured) return platformFailure("PLATFORM_NOT_CONFIGURED");

    const requestId = this.requestId();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}${ARKADIA_PLATFORM_PATH}${path}`, {
        method: "GET",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          [ARKADIA_CONTRACT_VERSION_HEADER]: ARKADIA_CONTRACT_VERSION,
          [ARKADIA_REQUEST_ID_HEADER]: requestId,
        },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
    } catch {
      return platformFailure(controller.signal.aborted ? "PLATFORM_TIMEOUT" : "PLATFORM_UNREACHABLE", {
        requestId,
      });
    } finally {
      clearTimeout(timer);
    }

    const echoedRequestId = response.headers.get(ARKADIA_REQUEST_ID_HEADER) ?? requestId;

    if (!response.ok) {
      // The body of an error response is read for its machine code and
      // correlator only; a body we cannot parse must not upgrade or downgrade
      // the status-derived failure.
      let envelope: ErrorEnvelope = { code: null, requestId: null };
      try {
        envelope = readErrorEnvelope(await response.json());
      } catch {
        envelope = { code: null, requestId: null };
      }
      return platformFailure(statusToCode(response.status), {
        status: response.status,
        platformCode: envelope.code,
        requestId: envelope.requestId ?? echoedRequestId,
      });
    }

    const raw = await readBoundedText(response);
    if (raw === null) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { status: response.status, requestId: echoedRequestId });
    }
    const envelope = parseEnvelope(raw);
    if ("failure" in envelope) {
      return platformFailure(envelope.failure, { status: response.status, requestId: echoedRequestId });
    }
    return { ok: true, data: envelope.value, request_id: echoedRequestId };
  }

  /** §5.1 — verified subject claims for the calling account. */
  async getIdentity(token: string): Promise<ArkadiaResult<ArkadiaClaimIdentity>> {
    const response = await this.getJson(token, "/me");
    if (!response.ok) return response;
    const subject = response.data.subject;
    if (!isRecord(subject)) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
    }
    const subjectRef = asString(subject.subject_ref);
    if (subjectRef === null) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
    }
    return {
      ok: true,
      request_id: response.request_id,
      data: {
        subject_ref: subjectRef,
        provider: asString(subject.provider) ?? "unknown",
        email: asString(subject.email),
        email_verified: subject.email_verified === true,
      },
    };
  }

  /** §5.2 — the caller's own workspaces, personal and organisational. */
  async listWorkspaces(token: string): Promise<ArkadiaResult<ArkadiaWorkspaceMembership[]>> {
    const response = await this.getJson(token, "/me/workspaces");
    if (!response.ok) return response;
    const items = response.data.items;
    if (!Array.isArray(items)) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
    }
    const workspaces: ArkadiaWorkspaceMembership[] = [];
    for (const item of items) {
      if (!isRecord(item)) {
        return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
      }
      const workspaceId = asString(item.id);
      if (workspaceId === null) {
        return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
      }
      const membership = isRecord(item.membership) ? item.membership : {};
      workspaces.push({
        workspace_id: workspaceId,
        workspace_type: asWorkspaceType(item.workspace_type),
        display_name: asString(item.display_name) ?? "",
        lifecycle: asString(item.lifecycle) ?? "UNKNOWN",
        caller_role: asString(membership.role) ?? "UNKNOWN",
        caller_status: asString(membership.status) ?? "UNKNOWN",
      });
    }
    return { ok: true, request_id: response.request_id, data: workspaces };
  }

  /**
   * §5.4 — installation state for this product in one workspace.
   *
   * A `404` here is an answer, not an outage: the adapter asked "is product P
   * installed for this workspace" and the platform said no. It is reported as
   * `null`, and every other failure is still a failure. Collapsing the two by
   * returning `null` for any error would let an unreachable platform read as
   * "not installed" and hide the outage.
   */
  async getInstallation(
    token: string,
    workspaceId: string,
    productId: string,
  ): Promise<ArkadiaResult<ArkadiaInstallation | null>> {
    const response = await this.getJson(
      token,
      `/organisation-workspaces/${encodeURIComponent(workspaceId)}/product-installations/${encodeURIComponent(productId)}`,
    );
    if (!response.ok) {
      if (response.code === "PLATFORM_NOT_FOUND") {
        return { ok: true, data: null, request_id: response.request_id };
      }
      return response;
    }
    const installation = response.data.installation;
    if (!isRecord(installation)) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
    }
    const installationId = asString(installation.id);
    const state = asString(installation.state);
    if (installationId === null || state === null) {
      return platformFailure("PLATFORM_MALFORMED_RESPONSE", { requestId: response.request_id });
    }
    return {
      ok: true,
      request_id: response.request_id,
      data: {
        installation_id: installationId,
        product_id: asString(installation.product_id) ?? productId,
        state,
      },
    };
  }
}

export function createArkadiaClient(options: ArkadiaPlatformClientOptions): ArkadiaPlatformClient {
  return new ArkadiaPlatformClient(options);
}
