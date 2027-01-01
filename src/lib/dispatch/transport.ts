import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The publishing transport for distribution (directive deliverable 2, domain 10).
 *
 * This module is deliberately free of Prisma and of Next request state: it takes a
 * resolved target and a payload and either delivers or reports why it did not. It
 * never throws for a delivery failure — a transport failure is a result, not an
 * exception — so the caller can record the attempt before failing closed.
 */

/** Only secrets designated for dispatch may be resolved, so pointing
 * `credentialRef` at an unrelated environment variable cannot turn it into a
 * signing key. */
export const DISPATCH_SECRET_PREFIX = "MEDIAOS_DISPATCH_SECRET_";
export const DISPATCH_SECRET_MIN_LENGTH = 32;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MIN_TIMEOUT_MS = 200;
export const MAX_TIMEOUT_MS = 30_000;
export const MAX_DELIVERY_ATTEMPTS = 3;

const CREDENTIAL_REF_PATTERN = /^MEDIAOS_DISPATCH_SECRET_[A-Z0-9_]{1,64}$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

export type DispatchTarget = {
  name: string;
  transport: "MANUAL" | "HTTP_WEBHOOK";
  endpointUrl: string | null;
  credentialRef: string | null;
};

export type DispatchConfigCode =
  | "TRANSPORT_NOT_CONFIGURED"
  | "ENDPOINT_INVALID"
  | "CREDENTIAL_NOT_CONFIGURED";

export type ResolvedTransport =
  | {
      configured: true;
      endpoint: URL;
      endpointHost: string;
      credentialRef: string;
      secret: string;
      timeoutMs: number;
    }
  | { configured: false; code: DispatchConfigCode; reason: string };

/**
 * A loopback endpoint is allowed over plain HTTP because it is the only address a
 * test or an operator can run without a certificate; every other endpoint must be
 * HTTPS, so a delivery never crosses a network in clear text.
 */
function endpointRefusal(endpoint: URL): string | null {
  if (endpoint.username || endpoint.password) {
    return "The endpoint must not embed credentials; the signing secret is the credential.";
  }
  if (endpoint.protocol === "https:") return null;
  if (endpoint.protocol === "http:" && LOOPBACK_HOSTS.has(endpoint.hostname)) return null;
  return `The endpoint must use HTTPS (only a loopback host may use HTTP), not ${endpoint.protocol.replace(":", "")}.`;
}

export function resolveTransport(
  target: DispatchTarget,
  env: Record<string, string | undefined> = process.env,
): ResolvedTransport {
  if (target.transport !== "HTTP_WEBHOOK") {
    return {
      configured: false,
      code: "TRANSPORT_NOT_CONFIGURED",
      reason: `“${target.name}” has no publishing transport, so a delivery cannot be transmitted to it.`,
    };
  }

  if (!target.endpointUrl) {
    return {
      configured: false,
      code: "TRANSPORT_NOT_CONFIGURED",
      reason: `“${target.name}” has no endpoint URL, so a delivery cannot be transmitted to it.`,
    };
  }

  let endpoint: URL;
  try {
    endpoint = new URL(target.endpointUrl);
  } catch {
    return {
      configured: false,
      code: "ENDPOINT_INVALID",
      reason: `“${target.name}” has an endpoint that is not a valid URL.`,
    };
  }

  const refusal = endpointRefusal(endpoint);
  if (refusal) {
    return { configured: false, code: "ENDPOINT_INVALID", reason: `“${target.name}”: ${refusal}` };
  }

  if (!target.credentialRef || !CREDENTIAL_REF_PATTERN.test(target.credentialRef)) {
    return {
      configured: false,
      code: "CREDENTIAL_NOT_CONFIGURED",
      reason: `“${target.name}” has no signing credential. Use an environment variable named ${DISPATCH_SECRET_PREFIX}… holding at least ${DISPATCH_SECRET_MIN_LENGTH} characters.`,
    };
  }

  const secret = env[target.credentialRef];
  if (!secret || secret.length < DISPATCH_SECRET_MIN_LENGTH) {
    return {
      configured: false,
      code: "CREDENTIAL_NOT_CONFIGURED",
      reason: `The signing secret ${target.credentialRef} is not set in this environment, so “${target.name}” cannot be signed.`,
    };
  }

  const configuredTimeout = Number(env.MEDIAOS_DISPATCH_TIMEOUT_MS ?? "");
  const timeoutMs =
    Number.isFinite(configuredTimeout) && configuredTimeout >= MIN_TIMEOUT_MS
      ? Math.min(configuredTimeout, MAX_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;

  return {
    configured: true,
    endpoint,
    endpointHost: endpoint.host,
    credentialRef: target.credentialRef,
    secret,
    timeoutMs,
  };
}

export type DispatchEnvelopeInput = {
  dispatchId: string;
  idempotencyKey: string;
  issuedAt: string;
  channel: string;
  destination: { id: string; name: string; externalRef: string | null };
  asset: { id: string; title: string; mediaType: string };
  version: {
    id: string;
    versionNumber: number;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
  };
  editorialEntry: { id: string; title: string; channel: string; status: string } | null;
  note: string | null;
  content: Buffer;
};

/**
 * The signed body. Field order is explicit rather than inherited from a caller's
 * object literal, so the digest is stable for a given set of facts.
 */
export function buildEnvelope(input: DispatchEnvelopeInput): { body: string; digest: string } {
  const contentSha256 = createHash("sha256").update(input.content).digest("hex");
  const body = JSON.stringify({
    schema: "mediaos.distribution.delivery/1",
    dispatch_id: input.dispatchId,
    idempotency_key: input.idempotencyKey,
    issued_at: input.issuedAt,
    channel: input.channel,
    destination: {
      id: input.destination.id,
      name: input.destination.name,
      external_ref: input.destination.externalRef,
    },
    asset: { id: input.asset.id, title: input.asset.title, media_type: input.asset.mediaType },
    version: {
      id: input.version.id,
      version_number: input.version.versionNumber,
      filename: input.version.filename,
      mime_type: input.version.mimeType,
      size_bytes: input.version.sizeBytes,
      checksum_sha256: input.version.checksum,
    },
    editorial_entry: input.editorialEntry
      ? {
          id: input.editorialEntry.id,
          title: input.editorialEntry.title,
          channel: input.editorialEntry.channel,
          status: input.editorialEntry.status,
        }
      : null,
    note: input.note,
    content: {
      encoding: "base64",
      byte_size: input.content.byteLength,
      sha256: contentSha256,
      data: input.content.toString("base64"),
    },
  });
  return { body, digest: createHash("sha256").update(body).digest("hex") };
}

export function signBody(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Constant-time comparison, exported so a receiver can verify a signature without
 * leaking a matching prefix length through early exit. */
export function signatureMatches(expected: string, provided: string): boolean {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(provided, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export type DeliveryResult =
  | {
      ok: true;
      httpStatus: number;
      remoteRef: string | null;
      attempts: number;
      digest: string;
    }
  | {
      ok: false;
      code: "NETWORK" | "TIMEOUT" | "HTTP_REJECTED" | "HTTP_UNAVAILABLE";
      httpStatus: number | null;
      message: string;
      attempts: number;
      digest: string;
    };

export type DeliverInput = {
  transport: Extract<ResolvedTransport, { configured: true }>;
  body: string;
  digest: string;
  dispatchId: string;
  idempotencyKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function remoteRefFrom(response: Response, bodyText: string): string | null {
  const header = response.headers.get("x-mediaos-delivery-id");
  if (header && header.trim()) return header.trim().slice(0, 200);
  if (!bodyText) return null;
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      for (const key of ["delivery_id", "deliveryId", "id"]) {
        const value = record[key];
        if (typeof value === "string" && value.trim()) return value.trim().slice(0, 200);
        if (typeof value === "number" && Number.isFinite(value)) return String(value);
      }
    }
  } catch {
    return null;
  }
  return null;
}

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Deliver the envelope, retrying only what is safe to retry: a network error, a
 * timeout, `429` and `5xx`. A `4xx` refusal is final — retrying it would repeat a
 * delivery the receiver has already rejected.
 */
export async function deliverDispatch(input: DeliverInput): Promise<DeliveryResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? defaultSleep;
  const now = input.now ?? (() => new Date());
  let attempts = 0;
  let lastMessage = "The delivery was not attempted.";

  while (attempts < MAX_DELIVERY_ATTEMPTS) {
    attempts += 1;
    const timestamp = String(Math.floor(now().getTime() / 1000));
    const signature = signBody(input.transport.secret, timestamp, input.body);

    let response: Response;
    try {
      response = await doFetch(input.transport.endpoint.toString(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "mediaos-dispatch/1",
          "x-mediaos-schema": "mediaos.distribution.delivery/1",
          "x-mediaos-dispatch-id": input.dispatchId,
          "x-mediaos-timestamp": timestamp,
          "x-mediaos-signature": `sha256=${signature}`,
          "idempotency-key": input.idempotencyKey,
        },
        body: input.body,
        signal: AbortSignal.timeout(input.transport.timeoutMs),
        redirect: "error",
      });
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      lastMessage = timedOut
        ? `${input.transport.endpointHost} did not answer within ${input.transport.timeoutMs} ms.`
        : `${input.transport.endpointHost} could not be reached.`;
      if (attempts < MAX_DELIVERY_ATTEMPTS) {
        await sleep(Math.min(250 * 2 ** (attempts - 1), 2_000));
        continue;
      }
      return {
        ok: false,
        code: timedOut ? "TIMEOUT" : "NETWORK",
        httpStatus: null,
        message: lastMessage,
        attempts,
        digest: input.digest,
      };
    }

    const bodyText = await response.text().catch(() => "");

    if (response.ok) {
      return {
        ok: true,
        httpStatus: response.status,
        remoteRef: remoteRefFrom(response, bodyText),
        attempts,
        digest: input.digest,
      };
    }

    lastMessage = `${input.transport.endpointHost} answered ${response.status}.`;
    if (isRetryable(response.status) && attempts < MAX_DELIVERY_ATTEMPTS) {
      await sleep(Math.min(250 * 2 ** (attempts - 1), 2_000));
      continue;
    }
    return {
      ok: false,
      code: isRetryable(response.status) ? "HTTP_UNAVAILABLE" : "HTTP_REJECTED",
      httpStatus: response.status,
      message: lastMessage,
      attempts,
      digest: input.digest,
    };
  }

  return {
    ok: false,
    code: "HTTP_UNAVAILABLE",
    httpStatus: null,
    message: lastMessage,
    attempts,
    digest: input.digest,
  };
}
