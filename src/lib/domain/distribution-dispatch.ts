import { createHash } from "node:crypto";
import { Prisma, type DistributionRecord } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission } from "@/lib/auth/policy";
import {
  buildEnvelope,
  deliverDispatch,
  resolveTransport,
  type ResolvedTransport,
} from "@/lib/dispatch/transport";
import { AppError, ConflictError, NotFoundError, ServiceUnavailableError } from "@/lib/errors";
import { requireStorage } from "@/lib/storage";
import { distributionDispatchSchema, parseInput } from "@/lib/validation/schemas";
import { findDistributionDestination, findEditorialEntry, findMediaAsset } from "./guards";

/**
 * Automated dispatch (directive deliverable 2, domain 10).
 *
 * `recordDistribution` records a delivery a person performed elsewhere. This module
 * *performs* one: it signs the approved version, transmits it, and only writes a
 * `DistributionRecord` when the receiver acknowledged it. A failed attempt leaves a
 * `DistributionDispatchAttempt` and no record, so "we tried" and "it happened" are
 * never the same row.
 */

const DISTRIBUTABLE_LIFECYCLES = ["APPROVED", "PUBLISHED"] as const;
const MAX_DISPATCH_BYTES = 64 * 1024 * 1024;
const ATTEMPT_INCLUDE = {
  destination: { select: { id: true, name: true, channel: true, status: true } },
  mediaAsset: { select: { id: true, title: true } },
  mediaVersion: { select: { id: true, versionNumber: true, filename: true, checksum: true } },
  requestedBy: { select: { displayName: true } },
  record: { select: { id: true, state: true, evidenceRef: true } },
} satisfies Prisma.DistributionDispatchAttemptInclude;

export type DispatchStatus = {
  state: "CONFIGURED" | "NOT_CONFIGURED";
  dispatchableDestinations: number;
  message: string;
  destinations: Array<{ id: string; name: string; state: "CONFIGURED" | "NOT_CONFIGURED"; reason: string }>;
};

function transportRefusal(transport: Extract<ResolvedTransport, { configured: false }>): AppError {
  return transport.code === "TRANSPORT_NOT_CONFIGURED"
    ? new AppError(transport.reason, { status: 409, code: "DISPATCH_NOT_CONFIGURED" })
    : new ServiceUnavailableError(transport.reason);
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        throw new AppError("The stored version is larger than the dispatch size limit.", {
          status: 409,
          code: "DISPATCH_CONTENT_TOO_LARGE",
        });
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

export async function dispatchStatus(ctx: AuthContext): Promise<DispatchStatus> {
  assertPermission(ctx.membership.role, "distribution.read");
  const destinations = await prisma.distributionDestination.findMany({
    where: { institutionId: ctx.institution.id },
    select: { id: true, name: true, transport: true, endpointUrl: true, credentialRef: true, status: true },
    orderBy: [{ channel: "asc" }, { name: "asc" }],
  });

  const rows = destinations.map((destination) => {
    if (destination.status !== "ACTIVE") {
      return {
        id: destination.id,
        name: destination.name,
        state: "NOT_CONFIGURED" as const,
        reason: `“${destination.name}” is disabled, so nothing can be dispatched to it.`,
      };
    }
    const resolved = resolveTransport(destination);
    return {
      id: destination.id,
      name: destination.name,
      state: resolved.configured ? ("CONFIGURED" as const) : ("NOT_CONFIGURED" as const),
      reason: resolved.configured
        ? `“${destination.name}” accepts signed deliveries at ${resolved.endpointHost}.`
        : resolved.reason,
    };
  });

  const dispatchable = rows.filter((row) => row.state === "CONFIGURED");
  return {
    state: dispatchable.length > 0 ? "CONFIGURED" : "NOT_CONFIGURED",
    dispatchableDestinations: dispatchable.length,
    message:
      dispatchable.length > 0
        ? `This system can transmit an approved version itself to ${dispatchable.length} destination${dispatchable.length === 1 ? "" : "s"}. A failed transmission is recorded and writes no delivery.`
        : "No destination has a working publishing transport, so this system records deliveries after the fact and transmits nothing.",
    destinations: rows,
  };
}

export async function listDispatchAttempts(ctx: AuthContext, options: { mediaAssetId?: string } = {}) {
  assertPermission(ctx.membership.role, "distribution.read");
  return prisma.distributionDispatchAttempt.findMany({
    where: {
      institutionId: ctx.institution.id,
      ...(options.mediaAssetId ? { mediaAssetId: options.mediaAssetId } : {}),
    },
    include: ATTEMPT_INCLUDE,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function dispatchDistribution(
  ctx: AuthContext,
  raw: Record<string, unknown>,
): Promise<DistributionRecord> {
  assertPermission(ctx.membership.role, "distribution.manage");
  const input = parseInput(distributionDispatchSchema, raw);

  const destination = await findDistributionDestination(ctx, input.destinationId);
  if (destination.status !== "ACTIVE") {
    throw new ConflictError(
      `“${destination.name}” is disabled, so nothing can be dispatched to it until it is re-enabled.`,
    );
  }

  const transport = resolveTransport(destination);
  if (!transport.configured) throw transportRefusal(transport);

  const asset = await findMediaAsset(ctx, input.mediaAssetId);
  if (!DISTRIBUTABLE_LIFECYCLES.includes(asset.lifecycle as (typeof DISTRIBUTABLE_LIFECYCLES)[number])) {
    throw new ConflictError(
      `“${asset.title}” is ${asset.lifecycle.toLowerCase()}, so it cannot be dispatched until it is approved.`,
    );
  }

  const version = await prisma.mediaVersion.findFirst({
    where: { id: input.mediaVersionId, mediaAssetId: asset.id, institutionId: ctx.institution.id },
    select: {
      id: true,
      versionNumber: true,
      filename: true,
      mimeType: true,
      sizeBytes: true,
      checksum: true,
      storageKey: true,
    },
  });
  if (!version) throw new NotFoundError("That version does not belong to the chosen media asset.");

  let editorialEntry: { id: string; title: string; channel: string; status: string } | null = null;
  if (input.editorialEntryId) {
    const entry = await findEditorialEntry(ctx, input.editorialEntryId);
    if (entry.mediaAssetId && entry.mediaAssetId !== asset.id) {
      throw new ConflictError(
        `“${entry.title}” schedules a different media asset, so it cannot be this delivery's calendar entry.`,
      );
    }
    editorialEntry = { id: entry.id, title: entry.title, channel: entry.channel, status: entry.status };
  }

  const recorded = await prisma.distributionRecord.findFirst({
    where: { destinationId: destination.id, mediaVersionId: version.id },
    select: { id: true, state: true },
  });
  if (recorded) {
    throw new ConflictError(
      recorded.state === "WITHDRAWN"
        ? `Version ${version.versionNumber} was already delivered to “${destination.name}” and withdrawn. Upload a new version to dispatch again.`
        : `Version ${version.versionNumber} was already delivered to “${destination.name}”.`,
    );
  }

  const earlier = await prisma.distributionDispatchAttempt.findFirst({
    where: { destinationId: destination.id, mediaVersionId: version.id, state: { not: "FAILED" } },
    select: { id: true, state: true },
  });
  if (earlier) {
    throw new ConflictError(
      earlier.state === "PENDING"
        ? `A dispatch of version ${version.versionNumber} to “${destination.name}” is already in progress.`
        : `Version ${version.versionNumber} has already been dispatched to “${destination.name}”.`,
    );
  }

  if (version.sizeBytes > MAX_DISPATCH_BYTES) {
    throw new AppError("The version is larger than the dispatch size limit.", {
      status: 409,
      code: "DISPATCH_CONTENT_TOO_LARGE",
    });
  }

  const storage = requireStorage();
  const stored = await storage.get(version.storageKey);
  if (!stored) {
    throw new ServiceUnavailableError(
      `The stored file for version ${version.versionNumber} is not available, so nothing was transmitted.`,
    );
  }
  const content = await streamToBuffer(stored.body, MAX_DISPATCH_BYTES);
  const actualChecksum = createHash("sha256").update(content).digest("hex");
  if (actualChecksum !== version.checksum) {
    throw new AppError(
      `The stored file for version ${version.versionNumber} does not match its recorded checksum, so nothing was transmitted.`,
      { status: 409, code: "DISPATCH_CONTENT_MISMATCH" },
    );
  }

  const idempotencyKey = dispatchIdempotencyKey(destination.id, version.id);

  let attempt;
  try {
    attempt = await prisma.distributionDispatchAttempt.create({
      data: {
        institutionId: ctx.institution.id,
        destinationId: destination.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        transport: "HTTP_WEBHOOK",
        endpointHost: transport.endpointHost,
        idempotencyKey,
        requestedById: ctx.user.id,
      },
      select: { id: true },
    });
  } catch (error) {
    // The partial unique index is the concurrency authority; the check above is only
    // a readable refusal for the common case.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError(
        `A dispatch of version ${version.versionNumber} to “${destination.name}” is already in progress or complete.`,
      );
    }
    throw error;
  }

  const { body, digest } = buildEnvelope({
    dispatchId: attempt.id,
    idempotencyKey,
    issuedAt: new Date().toISOString(),
    channel: destination.channel,
    destination: { id: destination.id, name: destination.name, externalRef: destination.externalRef },
    asset: { id: asset.id, title: asset.title, mediaType: asset.mediaType },
    version: {
      id: version.id,
      versionNumber: version.versionNumber,
      filename: version.filename,
      mimeType: version.mimeType,
      sizeBytes: version.sizeBytes,
      checksum: version.checksum,
    },
    editorialEntry,
    note: input.note ?? null,
    content,
  });

  const result = await deliverDispatch({
    transport,
    body,
    digest,
    dispatchId: attempt.id,
    idempotencyKey,
  });

  const completedAt = new Date();

  if (!result.ok) {
    await prisma.$transaction(async (tx) => {
      await tx.distributionDispatchAttempt.update({
        where: { id: attempt.id },
        data: {
          state: "FAILED",
          attemptCount: result.attempts,
          httpStatus: result.httpStatus,
          errorCode: result.code,
          errorMessage: result.message.slice(0, 500),
          requestDigest: result.digest,
          completedAt,
        },
      });
      await recordActivity(tx, ctx, {
        action: "distribution.dispatch_failed",
        entityType: "distribution_dispatch_attempt",
        entityId: attempt.id,
        summary: `Dispatch of “${asset.title}” v${version.versionNumber} to “${destination.name}” failed: ${result.message}`,
        metadata: {
          channel: destination.channel,
          destinationId: destination.id,
          mediaAssetId: asset.id,
          mediaVersionId: version.id,
          versionNumber: version.versionNumber,
          errorCode: result.code,
          httpStatus: result.httpStatus,
          attempts: result.attempts,
          endpointHost: transport.endpointHost,
          requestDigest: result.digest,
        },
      });
    });

    throw new AppError(
      `The delivery was not accepted by ${transport.endpointHost}: ${result.message} No delivery was recorded.`,
      { status: 502, code: "DISPATCH_FAILED" },
    );
  }

  return prisma.$transaction(async (tx) => {
    const record = await tx.distributionRecord.create({
      data: {
        institutionId: ctx.institution.id,
        destinationId: destination.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        editorialEntryId: editorialEntry?.id ?? null,
        deliveryMode: "AUTOMATED",
        evidenceRef: `dispatch:${attempt.id}`,
        note: input.note ?? null,
        deliveredAt: completedAt,
        recordedById: ctx.user.id,
      },
    });
    await tx.distributionDispatchAttempt.update({
      where: { id: attempt.id },
      data: {
        state: "SUCCEEDED",
        attemptCount: result.attempts,
        httpStatus: result.httpStatus,
        remoteRef: result.remoteRef,
        requestDigest: result.digest,
        recordId: record.id,
        completedAt,
      },
    });
    await recordActivity(tx, ctx, {
      action: "distribution.dispatched",
      entityType: "distribution_record",
      entityId: record.id,
      summary: `Dispatched “${asset.title}” v${version.versionNumber} to ${destination.channel.toLowerCase()} destination “${destination.name}”`,
      metadata: {
        channel: destination.channel,
        destinationId: destination.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        versionNumber: version.versionNumber,
        deliveryMode: record.deliveryMode,
        httpStatus: result.httpStatus,
        remoteRef: result.remoteRef,
        attempts: result.attempts,
        endpointHost: transport.endpointHost,
        requestDigest: result.digest,
        dispatchAttemptId: attempt.id,
      },
    });
    return record;
  });
}

/** Stable across attempts and processes, so a receiver can deduplicate a replay. */
export function dispatchIdempotencyKey(destinationId: string, mediaVersionId: string): string {
  return createHash("sha256").update(`${destinationId}:${mediaVersionId}`).digest("hex");
}
