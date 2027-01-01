import {
  Prisma,
  type DeliveryMode,
  type DistributionRecordState,
  type EditorialChannel,
  type MediaLifecycle,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { resolveTransport } from "@/lib/dispatch/transport";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission } from "@/lib/auth/policy";
import { AppError, ConflictError, NotFoundError } from "@/lib/errors";
import {
  distributionDestinationSchema,
  distributionDestinationStatusSchema,
  distributionRecordSchema,
  distributionWithdrawSchema,
  parseInput,
} from "@/lib/validation/schemas";
import { findDistributionDestination, findEditorialEntry, findMediaAsset } from "./guards";

export type DistributionFilters = {
  state?: DistributionRecordState | "ALL";
  channel?: EditorialChannel | "ALL";
  destinationId?: string;
};

/**
 * Distribution records what a person delivered. No transport is configured, so an
 * automated dispatch request is refused rather than writing a record that claims a
 * delivery nobody performed.
 */
export const DISPATCH_ADAPTER = {
  reason:
    "This action records a delivery that already happened. To have this system transmit a version itself, dispatch it to a destination with a publishing transport.",
};

const DISTRIBUTABLE_LIFECYCLES: MediaLifecycle[] = ["APPROVED", "PUBLISHED"];

const DESTINATION_INCLUDE = {
  createdBy: { select: { displayName: true } },
  _count: { select: { records: true } },
} satisfies Prisma.DistributionDestinationInclude;

const RECORD_INCLUDE = {
  destination: { select: { id: true, name: true, channel: true, status: true } },
  mediaAsset: { select: { id: true, title: true, lifecycle: true } },
  mediaVersion: { select: { id: true, versionNumber: true, filename: true, checksum: true } },
  editorialEntry: { select: { id: true, title: true, channel: true } },
  recordedBy: { select: { displayName: true } },
} satisfies Prisma.DistributionRecordInclude;

function lifecyleRefusal(lifecycle: MediaLifecycle, title: string): string {
  switch (lifecycle) {
    case "ORIGINAL":
    case "REVIEW":
      return `“${title}” is ${lifecycle.toLowerCase()}, so no delivery can be recorded for it until it is approved.`;
    case "ARCHIVED":
      return `“${title}” is archived, so a new delivery cannot be recorded for it.`;
    default:
      return `“${title}” is not in a distributable state.`;
  }
}

function assertDeliveryModeSupported(mode: DeliveryMode): void {
  if (mode === "AUTOMATED") {
    throw new AppError(DISPATCH_ADAPTER.reason, { status: 409, code: "DISPATCH_NOT_CONFIGURED" });
  }
}

export async function listDestinations(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "distribution.read");
  return prisma.distributionDestination.findMany({
    where: { institutionId: ctx.institution.id },
    include: DESTINATION_INCLUDE,
    orderBy: [{ channel: "asc" }, { name: "asc" }],
  });
}

export async function listDistributionRecords(ctx: AuthContext, filters: DistributionFilters = {}) {
  assertPermission(ctx.membership.role, "distribution.read");
  const where: Prisma.DistributionRecordWhereInput = { institutionId: ctx.institution.id };
  if (filters.state && filters.state !== "ALL") where.state = filters.state;
  if (filters.destinationId) where.destinationId = filters.destinationId;
  if (filters.channel && filters.channel !== "ALL") {
    where.destination = { channel: filters.channel };
  }

  return prisma.distributionRecord.findMany({
    where,
    include: RECORD_INCLUDE,
    orderBy: [{ deliveredAt: "desc" }, { createdAt: "desc" }],
    take: 300,
  });
}

/** Approved or published media that no destination has received. */
export async function listAwaitingDistribution(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "distribution.read");
  return prisma.mediaAsset.findMany({
    where: {
      institutionId: ctx.institution.id,
      lifecycle: { in: DISTRIBUTABLE_LIFECYCLES },
      distributionRecords: { none: {} },
    },
    select: { id: true, title: true, lifecycle: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function listDistributionOptions(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "distribution.read");
  const [destinations, assets, entries] = await Promise.all([
    prisma.distributionDestination.findMany({
      where: { institutionId: ctx.institution.id, status: "ACTIVE" },
      select: { id: true, name: true, channel: true },
      orderBy: [{ channel: "asc" }, { name: "asc" }],
    }),
    prisma.mediaAsset.findMany({
      where: { institutionId: ctx.institution.id, lifecycle: { in: DISTRIBUTABLE_LIFECYCLES } },
      select: {
        id: true,
        title: true,
        lifecycle: true,
        versions: {
          select: { id: true, versionNumber: true, filename: true, isOriginal: true },
          orderBy: { versionNumber: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.editorialEntry.findMany({
      where: { institutionId: ctx.institution.id },
      select: { id: true, title: true, channel: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  return { destinations, assets, entries };
}

export async function getDistributionSummary(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "distribution.read");
  const institutionId = ctx.institution.id;
  const [destinationRows, recordRows, awaitingDistribution, dispatchTargets] = await Promise.all([
    prisma.distributionDestination.groupBy({
      by: ["status"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.distributionRecord.groupBy({
      by: ["state"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.mediaAsset.count({
      where: {
        institutionId,
        lifecycle: { in: DISTRIBUTABLE_LIFECYCLES },
        distributionRecords: { none: {} },
      },
    }),
    prisma.distributionDestination.findMany({
      where: { institutionId, status: "ACTIVE" },
      select: { name: true, transport: true, endpointUrl: true, credentialRef: true },
    }),
  ]);

  const destinations = { total: 0, active: 0, disabled: 0 };
  for (const row of destinationRows) {
    destinations.total += row._count._all;
    if (row.status === "ACTIVE") destinations.active = row._count._all;
    if (row.status === "DISABLED") destinations.disabled = row._count._all;
  }

  const records = { total: 0, recorded: 0, withdrawn: 0 };
  for (const row of recordRows) {
    records.total += row._count._all;
    if (row.state === "RECORDED") records.recorded = row._count._all;
    if (row.state === "WITHDRAWN") records.withdrawn = row._count._all;
  }

  const dispatchTargetsConfigured = dispatchTargets.filter(
    (target) => resolveTransport(target).configured,
  ).length;

  return {
    destinations,
    records,
    awaitingDistribution,
    dispatchAdapter: dispatchTargetsConfigured > 0 ? "CONFIGURED" : "NOT_CONFIGURED",
    dispatchTargetsConfigured,
  };
}

export async function createDestination(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "distribution.manage");
  const input = parseInput(distributionDestinationSchema, raw);
  const transport = input.transport ?? "MANUAL";
  // The endpoint host, never the full URL: a path or query string is not audit data.
  const endpointHost =
    transport === "HTTP_WEBHOOK" && input.endpointUrl ? new URL(input.endpointUrl).host : null;

  const clash = await prisma.distributionDestination.findFirst({
    where: {
      institutionId: ctx.institution.id,
      channel: input.channel,
      name: { equals: input.name, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (clash) {
    throw new ConflictError(`A ${input.channel.toLowerCase()} destination called “${input.name}” already exists.`);
  }

  return prisma.$transaction(async (tx) => {
    let destination;
    try {
      destination = await tx.distributionDestination.create({
        data: {
          institutionId: ctx.institution.id,
          channel: input.channel,
          name: input.name,
          externalRef: input.externalRef ?? null,
          notes: input.notes ?? null,
          transport,
          endpointUrl: transport === "HTTP_WEBHOOK" ? (input.endpointUrl ?? null) : null,
          credentialRef: transport === "HTTP_WEBHOOK" ? (input.credentialRef ?? null) : null,
          createdById: ctx.user.id,
        },
      });
    } catch (error) {
      // The unique (institution, channel, name) index is the race-safe authority.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictError(`A ${input.channel.toLowerCase()} destination called “${input.name}” already exists.`);
      }
      throw error;
    }
    await recordActivity(tx, ctx, {
      action: "distribution.destination_created",
      entityType: "distribution_destination",
      entityId: destination.id,
      summary: `Added ${destination.channel.toLowerCase()} destination “${destination.name}”`,
      metadata: {
        channel: destination.channel,
        externalRef: destination.externalRef,
        externalRefRecorded: destination.externalRef !== null,
        transport: destination.transport,
        endpointHost,
        credentialRef: destination.credentialRef,
      },
    });
    return destination;
  });
}

export async function setDestinationStatus(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "distribution.manage");
  const input = parseInput(distributionDestinationStatusSchema, raw);
  const existing = await findDistributionDestination(ctx, input.destinationId);

  if (existing.status === input.status) {
    throw new ConflictError(`“${existing.name}” is already ${existing.status.toLowerCase()}.`);
  }

  return prisma.$transaction(async (tx) => {
    const destination = await tx.distributionDestination.update({
      where: { id: existing.id },
      data: { status: input.status },
    });
    await recordActivity(tx, ctx, {
      action: input.status === "ACTIVE" ? "distribution.destination_enabled" : "distribution.destination_disabled",
      entityType: "distribution_destination",
      entityId: destination.id,
      summary:
        input.status === "ACTIVE"
          ? `Re-enabled ${destination.channel.toLowerCase()} destination “${destination.name}”`
          : `Disabled ${destination.channel.toLowerCase()} destination “${destination.name}”`,
      metadata: { channel: destination.channel, previousStatus: existing.status, status: destination.status },
    });
    return destination;
  });
}

export async function recordDistribution(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "distribution.manage");
  const input = parseInput(distributionRecordSchema, raw);

  assertDeliveryModeSupported(input.deliveryMode);

  const destination = await findDistributionDestination(ctx, input.destinationId);
  if (destination.status !== "ACTIVE") {
    throw new ConflictError(
      `“${destination.name}” is disabled, so a delivery cannot be recorded against it until it is re-enabled.`,
    );
  }

  const asset = await findMediaAsset(ctx, input.mediaAssetId);
  if (!DISTRIBUTABLE_LIFECYCLES.includes(asset.lifecycle)) {
    throw new ConflictError(lifecyleRefusal(asset.lifecycle, asset.title));
  }

  const version = await prisma.mediaVersion.findFirst({
    where: {
      id: input.mediaVersionId,
      mediaAssetId: asset.id,
      institutionId: ctx.institution.id,
    },
    select: { id: true, versionNumber: true, filename: true, checksum: true },
  });
  if (!version) {
    throw new NotFoundError("That version does not belong to the chosen media asset.");
  }

  if (input.editorialEntryId) {
    const entry = await findEditorialEntry(ctx, input.editorialEntryId);
    if (entry.mediaAssetId && entry.mediaAssetId !== asset.id) {
      throw new ConflictError(
        `“${entry.title}” schedules a different media asset, so it cannot be the calendar entry for this delivery.`,
      );
    }
  }

  const clash = await prisma.distributionRecord.findFirst({
    where: { destinationId: destination.id, mediaVersionId: version.id },
    select: { id: true, state: true, withdrawnAt: true },
  });
  if (clash) {
    throw new ConflictError(
      clash.state === "WITHDRAWN"
        ? `Version ${version.versionNumber} was already delivered to “${destination.name}” and withdrawn. Upload a new version to record a fresh delivery.`
        : `Version ${version.versionNumber} is already recorded as delivered to “${destination.name}”.`,
    );
  }

  const deliveredAt = new Date();
  return prisma.$transaction(async (tx) => {
    let record;
    try {
      record = await tx.distributionRecord.create({
        data: {
          institutionId: ctx.institution.id,
          destinationId: destination.id,
          mediaAssetId: asset.id,
          mediaVersionId: version.id,
          editorialEntryId: input.editorialEntryId ?? null,
          deliveryMode: input.deliveryMode,
          evidenceRef: input.evidenceRef ?? null,
          note: input.note ?? null,
          deliveredAt,
          recordedById: ctx.user.id,
        },
      });
    } catch (error) {
      // The unique (destination, version) index is the race-safe authority.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictError(
          `Version ${version.versionNumber} is already recorded as delivered to “${destination.name}”.`,
        );
      }
      throw error;
    }
    await recordActivity(tx, ctx, {
      action: "distribution.recorded",
      entityType: "distribution_record",
      entityId: record.id,
      summary: `Recorded delivery of “${asset.title}” v${version.versionNumber} to ${destination.channel.toLowerCase()} destination “${destination.name}”`,
      metadata: {
        channel: destination.channel,
        destinationId: destination.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        versionNumber: version.versionNumber,
        deliveryMode: record.deliveryMode,
        evidenceRef: record.evidenceRef,
      },
    });
    return record;
  });
}

export async function withdrawDistribution(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "distribution.manage");
  const input = parseInput(distributionWithdrawSchema, raw);

  const existing = await prisma.distributionRecord.findFirst({
    where: { id: input.recordId, institutionId: ctx.institution.id },
    include: { destination: { select: { name: true, channel: true } }, mediaAsset: { select: { title: true } } },
  });
  if (!existing) throw new NotFoundError("Distribution record not found.");
  if (existing.state === "WITHDRAWN") {
    throw new ConflictError("That delivery is already withdrawn.");
  }

  const withdrawnAt = new Date();
  return prisma.$transaction(async (tx) => {
    const record = await tx.distributionRecord.update({
      where: { id: existing.id },
      data: { state: "WITHDRAWN", withdrawnAt, withdrawalReason: input.reason },
    });
    await recordActivity(tx, ctx, {
      action: "distribution.withdrawn",
      entityType: "distribution_record",
      entityId: record.id,
      summary: `Withdrew “${existing.mediaAsset.title}” from ${existing.destination.channel.toLowerCase()} destination “${existing.destination.name}”`,
      metadata: {
        reason: input.reason,
        previousState: existing.state,
        evidenceRef: existing.evidenceRef,
        withdrawnAt: withdrawnAt.toISOString(),
      },
    });
    return record;
  });
}
