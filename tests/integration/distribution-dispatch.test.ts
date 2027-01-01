import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/context";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from "@/lib/errors";
import { registerMedia, transitionMedia } from "@/lib/domain/media";
import { createDestination, getDistributionSummary } from "@/lib/domain/distribution";
import {
  dispatchDistribution,
  dispatchStatus,
  listDispatchAttempts,
} from "@/lib/domain/distribution-dispatch";
import { signBody, signatureMatches } from "@/lib/dispatch/transport";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const SECRET = "integration-only-dispatch-secret-0123456789abcdef";
const CREDENTIAL_REF = "MEDIAOS_DISPATCH_SECRET_INTEGRATION";

const file = (name: string, body: string) =>
  new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

type Received = {
  signatureOk: boolean;
  contentSha256: string | null;
  idempotencyKey: string | null;
  body: string;
};

type Behaviour = (call: number) => { status: number; body?: string; delayMs?: number; headers?: Record<string, string> };

/**
 * A real HTTP receiver. Nothing is mocked: the transport's own `fetch` speaks to a
 * socket on loopback, and the receiver verifies the HMAC with the same secret the
 * dispatcher signed with. A test that stubbed `fetch` could not fail this way.
 */
async function startReceiver(secret: string, behaviours: Behaviour[]) {
  const received: Received[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const timestamp = String(request.headers["x-mediaos-timestamp"] ?? "");
      const provided = String(request.headers["x-mediaos-signature"] ?? "").replace(/^sha256=/, "");
      const expected = signBody(secret, timestamp, body);

      let contentSha256: string | null = null;
      try {
        const parsed = JSON.parse(body) as { content?: { data?: string; sha256?: string } };
        if (parsed.content?.data) {
          contentSha256 = createHash("sha256")
            .update(Buffer.from(parsed.content.data, "base64"))
            .digest("hex");
        }
      } catch {
        contentSha256 = null;
      }

      received.push({
        signatureOk: signatureMatches(expected, provided),
        contentSha256,
        idempotencyKey: (request.headers["idempotency-key"] as string | undefined) ?? null,
        body,
      });

      const behaviour = behaviours[Math.min(received.length, behaviours.length) - 1];
      const outcome = behaviour(received.length);
      const send = () => {
        response.writeHead(outcome.status, { "content-type": "application/json", ...outcome.headers });
        response.end(outcome.body ?? JSON.stringify({ delivery_id: `remote-${received.length}` }));
      };
      if (outcome.delayMs) setTimeout(send, outcome.delayMs);
      else send();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/deliveries`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let fixture: Fixture;
let receivers: Array<{ close: () => Promise<void> }> = [];

async function receiver(behaviours: Behaviour[]) {
  const started = await startReceiver(SECRET, behaviours);
  receivers.push(started);
  return started;
}

beforeEach(async () => {
  process.env[CREDENTIAL_REF] = SECRET;
  await resetTestData();
  fixture = await createFixture();
});

afterEach(async () => {
  delete process.env[CREDENTIAL_REF];
  delete process.env.MEDIAOS_DISPATCH_TIMEOUT_MS;
  for (const started of receivers) await started.close();
  receivers = [];
});

async function approvedAsset(ctx: AuthContext, title = "Sunday sermon master", body = "master-bytes") {
  const asset = await registerMedia(ctx, { title, mediaType: "VIDEO" }, file("master.txt", body));
  await transitionMedia(ctx, { mediaAssetId: asset.id, to: "REVIEW" });
  await transitionMedia(ctx, { mediaAssetId: asset.id, to: "APPROVED" });
  const version = await prisma.mediaVersion.findFirstOrThrow({
    where: { mediaAssetId: asset.id },
    orderBy: { versionNumber: "desc" },
  });
  return { asset, version };
}

async function webhookDestination(ctx: AuthContext, url: string, name = "Main channel") {
  return createDestination(ctx, {
    channel: "YOUTUBE",
    name,
    transport: "HTTP_WEBHOOK",
    endpointUrl: url,
    credentialRef: CREDENTIAL_REF,
  });
}

const dispatchInput = (
  destinationId: string,
  assetId: string,
  versionId: string,
  extra: Record<string, unknown> = {},
) => ({ destinationId, mediaAssetId: assetId, mediaVersionId: versionId, ...extra });

describe("dispatching an approved version", () => {
  it("transmits the version, records the delivery the destination acknowledged, and keeps the secret out of the body", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN, "Easter master", "easter-bytes");
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    const record = await dispatchDistribution(
      fixture.ctx.ADMIN,
      dispatchInput(target.id, asset.id, version.id, { note: "Publish to the channel" }),
    );

    expect(record.deliveryMode).toBe("AUTOMATED");
    expect(record.state).toBe("RECORDED");

    const attempt = await prisma.distributionDispatchAttempt.findFirstOrThrow({
      where: { destinationId: target.id, mediaVersionId: version.id },
    });
    expect(attempt.state).toBe("SUCCEEDED");
    expect(attempt.httpStatus).toBe(202);
    expect(attempt.remoteRef).toBe("remote-1");
    expect(attempt.attemptCount).toBe(1);
    expect(attempt.recordId).toBe(record.id);
    expect(record.evidenceRef).toBe(`dispatch:${attempt.id}`);

    // The receiver, not the sender, is the authority on what crossed the wire.
    expect(endpoint.received).toHaveLength(1);
    const received = endpoint.received[0];
    expect(received.signatureOk).toBe(true);
    expect(received.contentSha256).toBe(version.checksum);
    expect(received.body).not.toContain(SECRET);
    expect(received.idempotencyKey).toHaveLength(64);
    expect(await activityCount(fixture.institutionId, "distribution.dispatched")).toBe(1);
  });

  it("records nothing when the destination refuses the delivery", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 400, body: '{"error":"unsupported codec"}' })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    const failure = await dispatchDistribution(
      fixture.ctx.ADMIN,
      dispatchInput(target.id, asset.id, version.id),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe("DISPATCH_FAILED");
    expect((failure as AppError).status).toBe(502);

    // A refusal is final: one request, one failed attempt, no delivery record.
    expect(endpoint.received).toHaveLength(1);
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
    const attempt = await prisma.distributionDispatchAttempt.findFirstOrThrow({
      where: { destinationId: target.id },
    });
    expect(attempt.state).toBe("FAILED");
    expect(attempt.httpStatus).toBe(400);
    expect(attempt.errorCode).toBe("HTTP_REJECTED");
    expect(attempt.attemptCount).toBe(1);
    expect(attempt.recordId).toBeNull();
    expect(await activityCount(fixture.institutionId, "distribution.dispatch_failed")).toBe(1);
  });

  it("retries a 5xx with the same idempotency key and succeeds when the destination recovers", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([
      () => ({ status: 503 }),
      () => ({ status: 500 }),
      () => ({ status: 201, body: '{"delivery_id":"remote-final"}' }),
    ]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    const record = await dispatchDistribution(
      fixture.ctx.ADMIN,
      dispatchInput(target.id, asset.id, version.id),
    );

    expect(record.state).toBe("RECORDED");
    expect(endpoint.received).toHaveLength(3);
    const keys = new Set(endpoint.received.map((call) => call.idempotencyKey));
    expect(keys.size).toBe(1);
    expect([...keys][0]).toHaveLength(64);

    const attempt = await prisma.distributionDispatchAttempt.findFirstOrThrow({
      where: { destinationId: target.id },
    });
    expect(attempt.state).toBe("SUCCEEDED");
    expect(attempt.attemptCount).toBe(3);
    expect(attempt.remoteRef).toBe("remote-final");
  });

  it("gives up after three attempts and records the failure rather than a delivery", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 502 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, asset.id, version.id)),
    ).rejects.toBeInstanceOf(AppError);

    expect(endpoint.received).toHaveLength(3);
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
    const attempt = await prisma.distributionDispatchAttempt.findFirstOrThrow({
      where: { destinationId: target.id },
    });
    expect(attempt.state).toBe("FAILED");
    expect(attempt.attemptCount).toBe(3);
    expect(attempt.errorCode).toBe("HTTP_UNAVAILABLE");
  });

  it("abandons a destination that stops answering, and does not wait forever", async () => {
    process.env.MEDIAOS_DISPATCH_TIMEOUT_MS = "250";
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 200, delayMs: 3_000 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, asset.id, version.id)),
    ).rejects.toBeInstanceOf(AppError);

    const attempt = await prisma.distributionDispatchAttempt.findFirstOrThrow({
      where: { destinationId: target.id },
    });
    expect(attempt.state).toBe("FAILED");
    expect(attempt.errorCode ?? attempt.errorMessage).toContain("TIMEOUT");
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });
});

describe("refusals that write nothing", () => {
  it("refuses a destination with no publishing transport", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await createDestination(fixture.ctx.ADMIN, { channel: "SOCIAL", name: "Manual only" });

    const failure = await dispatchDistribution(
      fixture.ctx.ADMIN,
      dispatchInput(target.id, asset.id, version.id),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe("DISPATCH_NOT_CONFIGURED");
    expect(await prisma.distributionDispatchAttempt.count({ where: { destinationId: target.id } })).toBe(0);
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("refuses when the signing secret is absent, without contacting the endpoint", async () => {
    delete process.env[CREDENTIAL_REF];
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    const failure = await dispatchDistribution(
      fixture.ctx.ADMIN,
      dispatchInput(target.id, asset.id, version.id),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ServiceUnavailableError);
    expect(endpoint.received).toHaveLength(0);
    expect(await prisma.distributionDispatchAttempt.count({ where: { destinationId: target.id } })).toBe(0);
  });

  it("refuses a non-approved version and a disabled destination", async () => {
    const draft = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Draft master", mediaType: "VIDEO" },
      file("draft.txt", "draft-bytes"),
    );
    const version = await prisma.mediaVersion.findFirstOrThrow({ where: { mediaAssetId: draft.id } });
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, draft.id, version.id)),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(endpoint.received).toHaveLength(0);

    await prisma.distributionDestination.update({ where: { id: target.id }, data: { status: "DISABLED" } });
    const approved = await approvedAsset(fixture.ctx.ADMIN, "Second master");
    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, approved.asset.id, approved.version.id)),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(endpoint.received).toHaveLength(0);
    expect(await prisma.distributionDispatchAttempt.count()).toBe(0);
  });

  it("refuses a second dispatch of a version that was already delivered", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    await dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, asset.id, version.id));
    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, asset.id, version.id)),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(endpoint.received).toHaveLength(1);
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(1);
  });

  it("refuses a caller without the distribution.manage permission", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);

    await expect(
      dispatchDistribution(fixture.ctx.VIEWER, dispatchInput(target.id, asset.id, version.id)),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await prisma.distributionDispatchAttempt.count()).toBe(0);
  });

  it("keeps destinations tenant-scoped", async () => {
    const other = await createFixture();
    const endpoint = await receiver([() => ({ status: 202 })]);
    const foreign = await webhookDestination(other.ctx.OWNER, endpoint.url, "Foreign channel");
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);

    await expect(
      dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(foreign.id, asset.id, version.id)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(endpoint.received).toHaveLength(0);
  });
});

describe("the ledger and its single-flight authority", () => {
  it("refuses a concurrent second attempt at the database, not only in application code", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await createDestination(fixture.ctx.ADMIN, { channel: "WEBSITE", name: "Site" });

    const base = {
      institutionId: fixture.institutionId,
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      transport: "HTTP_WEBHOOK" as const,
      endpointHost: "publisher.example.org",
      idempotencyKey: "k",
      requestedById: fixture.ctx.ADMIN.user.id,
    };
    await prisma.distributionDispatchAttempt.create({ data: base });
    await expect(prisma.distributionDispatchAttempt.create({ data: base })).rejects.toThrow();

    // A failed attempt is the one state that does not block a retry.
    await prisma.distributionDispatchAttempt.updateMany({
      where: { destinationId: target.id },
      data: { state: "FAILED" },
    });
    await expect(prisma.distributionDispatchAttempt.create({ data: base })).resolves.toBeTruthy();
  });

  it("reports the transport state per destination without inventing one", async () => {
    const endpoint = await receiver([() => ({ status: 202 })]);
    const webhook = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);
    await createDestination(fixture.ctx.ADMIN, { channel: "SOCIAL", name: "Manual only" });

    const status = await dispatchStatus(fixture.ctx.VIEWER);
    expect(status.state).toBe("CONFIGURED");
    expect(status.dispatchableDestinations).toBe(1);
    expect(status.destinations.find((row) => row.id === webhook.id)?.state).toBe("CONFIGURED");

    const summary = await getDistributionSummary(fixture.ctx.VIEWER);
    expect(summary.dispatchAdapter).toBe("CONFIGURED");
    expect(summary.dispatchTargetsConfigured).toBe(1);

    delete process.env[CREDENTIAL_REF];
    const withoutSecret = await dispatchStatus(fixture.ctx.VIEWER);
    expect(withoutSecret.state).toBe("NOT_CONFIGURED");
    expect(withoutSecret.destinations.find((row) => row.id === webhook.id)?.state).toBe("NOT_CONFIGURED");
  });

  it("lists attempts for the institution and hides another tenant's", async () => {
    const other = await createFixture();
    const endpoint = await receiver([() => ({ status: 202 })]);
    const target = await webhookDestination(fixture.ctx.ADMIN, endpoint.url);
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    await dispatchDistribution(fixture.ctx.ADMIN, dispatchInput(target.id, asset.id, version.id));

    expect(await listDispatchAttempts(fixture.ctx.VIEWER)).toHaveLength(1);
    expect(await listDispatchAttempts(other.ctx.OWNER)).toHaveLength(0);
  });
});
