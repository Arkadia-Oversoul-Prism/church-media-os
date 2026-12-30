import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  buildEnvelope,
  deliverDispatch,
  resolveTransport,
  signBody,
  signatureMatches,
  type ResolvedTransport,
} from "@/lib/dispatch/transport";

const SECRET = "unit-only-dispatch-secret-0123456789abcdef";
const REF = "MEDIAOS_DISPATCH_SECRET_UNIT";
const env = { [REF]: SECRET } as NodeJS.ProcessEnv;

const target = (overrides: Partial<Parameters<typeof resolveTransport>[0]> = {}) => ({
  name: "Channel",
  transport: "HTTP_WEBHOOK" as const,
  endpointUrl: "https://publisher.example.org/deliveries",
  credentialRef: REF,
  ...overrides,
});

const configured = (overrides: Partial<Parameters<typeof resolveTransport>[0]> = {}) => {
  const resolved = resolveTransport(target(overrides), env);
  if (!resolved.configured) throw new Error(`expected configured, got ${resolved.code}`);
  return resolved;
};

describe("transport configuration", () => {
  it("refuses a destination with no transport", () => {
    const resolved = resolveTransport(target({ transport: "MANUAL" }), env);
    expect(resolved.configured).toBe(false);
    expect(!resolved.configured && resolved.code).toBe("TRANSPORT_NOT_CONFIGURED");
  });

  it("refuses a missing endpoint and an unparseable endpoint", () => {
    expect(resolveTransport(target({ endpointUrl: null }), env).configured).toBe(false);
    const invalid = resolveTransport(target({ endpointUrl: "publisher.example.org" }), env);
    expect(!invalid.configured && invalid.code).toBe("ENDPOINT_INVALID");
  });

  it("refuses plain HTTP beyond loopback, and credentials embedded in the URL", () => {
    const remote = resolveTransport(target({ endpointUrl: "http://publisher.example.org/deliveries" }), env);
    expect(!remote.configured && remote.code).toBe("ENDPOINT_INVALID");

    const withCredentials = resolveTransport(
      target({ endpointUrl: "https://user:pass@publisher.example.org/deliveries" }),
      env,
    );
    expect(!withCredentials.configured && withCredentials.code).toBe("ENDPOINT_INVALID");

    expect(resolveTransport(target({ endpointUrl: "http://127.0.0.1:8080/deliveries" }), env).configured).toBe(true);
  });

  it("only resolves credentials that carry the dispatch prefix", () => {
    // Pointing credentialRef at an unrelated variable must not make it a signing key.
    const wrong = resolveTransport(target({ credentialRef: "DATABASE_URL" }), {
      DATABASE_URL: "postgresql://user:password@db.example.org:5432/app",
    } as NodeJS.ProcessEnv);
    expect(!wrong.configured && wrong.code).toBe("CREDENTIAL_NOT_CONFIGURED");

    const missing = resolveTransport(target(), {} as NodeJS.ProcessEnv);
    expect(!missing.configured && missing.code).toBe("CREDENTIAL_NOT_CONFIGURED");

    const short = resolveTransport(target(), { [REF]: "too-short" } as NodeJS.ProcessEnv);
    expect(!short.configured && short.code).toBe("CREDENTIAL_NOT_CONFIGURED");
  });

  it("bounds the timeout it will accept from the environment", () => {
    expect(configured().timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(configured()).toBeTruthy();
    const tiny = resolveTransport(target(), { ...env, MEDIAOS_DISPATCH_TIMEOUT_MS: "5" } as NodeJS.ProcessEnv);
    expect(tiny.configured && tiny.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    const huge = resolveTransport(target(), { ...env, MEDIAOS_DISPATCH_TIMEOUT_MS: "999999" } as NodeJS.ProcessEnv);
    expect(huge.configured && huge.timeoutMs).toBe(MAX_TIMEOUT_MS);
  });
});

describe("the signed envelope", () => {
  const content = Buffer.from("sermon-master-bytes");

  const envelope = () =>
    buildEnvelope({
      dispatchId: "attempt-1",
      idempotencyKey: "key-1",
      issuedAt: "2026-12-30T00:00:00.000Z",
      channel: "YOUTUBE",
      destination: { id: "d1", name: "Main", externalRef: null },
      asset: { id: "a1", title: "Easter", mediaType: "VIDEO" },
      version: {
        id: "v1",
        versionNumber: 2,
        filename: "master.txt",
        mimeType: "text/plain",
        sizeBytes: content.byteLength,
        checksum: "abc",
      },
      editorialEntry: null,
      note: null,
      content,
    });

  it("carries the bytes, their size and their digest, and is stable", () => {
    const first = envelope();
    const second = envelope();
    expect(first.body).toBe(second.body);
    expect(first.digest).toBe(second.digest);
    const parsed = JSON.parse(first.body) as {
      content: { data: string; byte_size: number; sha256: string };
      destination: { external_ref: string | null };
    };
    expect(Buffer.from(parsed.content.data, "base64").toString("utf8")).toBe("sermon-master-bytes");
    expect(parsed.content.byte_size).toBe(content.byteLength);
    expect(parsed.destination.external_ref).toBeNull();
  });

  it("signs the timestamp and the body together, and rejects a mismatch", () => {
    const { body } = envelope();
    const signature = signBody(SECRET, "1000", body);

    expect(signatureMatches(signature, signBody(SECRET, "1000", body))).toBe(true);
    expect(signatureMatches(signature, signBody(SECRET, "1001", body))).toBe(false);
    expect(signatureMatches(signature, signBody(SECRET, "1000", body + " "))).toBe(false);
    expect(signatureMatches(signature, "short")).toBe(false);
    expect(signatureMatches(signature, signBody("another-secret-0123456789abcdefgh", "1000", body))).toBe(false);
  });
});

describe("retry classification", () => {
  const transport = configured() as Extract<ResolvedTransport, { configured: true }>;
  const base = {
    transport,
    body: "{}",
    digest: "digest",
    dispatchId: "attempt-1",
    idempotencyKey: "key-1",
    sleep: async () => {},
    now: () => new Date("2026-12-30T00:00:00.000Z"),
  };

  it("does not retry a 4xx refusal", async () => {
    let calls = 0;
    const result = await deliverDispatch({
      ...base,
      fetchImpl: (async () => {
        calls += 1;
        return new Response("no", { status: 422 });
      }) as unknown as typeof fetch,
    });
    expect(calls).toBe(1);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe("HTTP_REJECTED");
  });

  it("retries 5xx up to the bound and reports the last status", async () => {
    let calls = 0;
    const result = await deliverDispatch({
      ...base,
      fetchImpl: (async () => {
        calls += 1;
        return new Response("busy", { status: 503 });
      }) as unknown as typeof fetch,
    });
    expect(calls).toBe(3);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe("HTTP_UNAVAILABLE");
    expect(!result.ok && result.httpStatus).toBe(503);
  });

  it("takes the remote reference from a header before the body", async () => {
    const headerResult = await deliverDispatch({
      ...base,
      fetchImpl: (async () =>
        new Response('{"id":"body-id"}', {
          status: 200,
          headers: { "x-mediaos-delivery-id": "header-id" },
        })) as unknown as typeof fetch,
    });
    expect(headerResult.ok && headerResult.remoteRef).toBe("header-id");

    const bodyResult = await deliverDispatch({
      ...base,
      fetchImpl: (async () => new Response('{"delivery_id":"body-id"}', { status: 200 })) as unknown as typeof fetch,
    });
    expect(bodyResult.ok && bodyResult.remoteRef).toBe("body-id");
  });
});
