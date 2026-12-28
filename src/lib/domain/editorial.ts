import { Prisma, type EditorialChannel, type EditorialStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission } from "@/lib/auth/policy";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import {
  editorialCancelSchema,
  editorialEntryIdSchema,
  editorialEntrySchema,
  editorialEntryUpdateSchema,
  editorialScheduleSchema,
  parseInput,
} from "@/lib/validation/schemas";
import { isFutureSlot, resolveEditorialWindow } from "./editorial-window";
import { assertDepartmentExists, findEditorialEntry, findMediaAsset, findService, resolveDepartmentForWrite } from "./guards";

export type EditorialFilters = {
  status?: EditorialStatus | "ALL";
  channel?: EditorialChannel | "ALL";
  departmentId?: string;
};

const ENTRY_INCLUDE = {
  mediaAsset: { select: { id: true, title: true, lifecycle: true } },
  service: { select: { id: true, title: true, startsAt: true } },
  department: { select: { id: true, name: true } },
  ownerMembership: { include: { user: { select: { displayName: true } } } },
} satisfies Prisma.EditorialEntryInclude;

function scopeFilters(ctx: AuthContext, filters: EditorialFilters): Prisma.EditorialEntryWhereInput {
  const where: Prisma.EditorialEntryWhereInput = { institutionId: ctx.institution.id };
  if (filters.status && filters.status !== "ALL") where.status = filters.status;
  if (filters.channel && filters.channel !== "ALL") where.channel = filters.channel;
  if (filters.departmentId) where.departmentId = filters.departmentId;
  return where;
}

export async function listEditorialWindow(
  ctx: AuthContext,
  params: { from?: string; to?: string } & EditorialFilters = {},
) {
  assertPermission(ctx.membership.role, "calendar.read");
  const window = resolveEditorialWindow({ from: params.from, to: params.to }, ctx.institution.timezone);
  const entries = await prisma.editorialEntry.findMany({
    where: {
      ...scopeFilters(ctx, params),
      scheduledFor: { gte: window.from, lt: window.to },
    },
    include: ENTRY_INCLUDE,
    orderBy: [{ scheduledFor: "asc" }, { channel: "asc" }],
    take: 400,
  });
  return { window, entries };
}

/** Work that is planned but has no publication slot yet. */
export async function listUnscheduledEntries(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "calendar.read");
  return prisma.editorialEntry.findMany({
    where: { institutionId: ctx.institution.id, status: "PLANNED", scheduledFor: null },
    include: ENTRY_INCLUDE,
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
}

export async function getEditorialEntryDetail(ctx: AuthContext, id: string) {
  assertPermission(ctx.membership.role, "calendar.read");
  const entry = await prisma.editorialEntry.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      ...ENTRY_INCLUDE,
      createdBy: { select: { displayName: true } },
    },
  });
  if (!entry) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "editorial_entry", entityId: entry.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return { ...entry, activity };
}

export async function listEditorialOptions(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "calendar.read");
  const [services, assets, memberships, departments] = await Promise.all([
    prisma.service.findMany({
      where: { institutionId: ctx.institution.id },
      select: { id: true, title: true, startsAt: true },
      orderBy: { startsAt: "desc" },
      take: 100,
    }),
    prisma.mediaAsset.findMany({
      where: { institutionId: ctx.institution.id, lifecycle: "APPROVED" },
      select: { id: true, title: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.membership.findMany({
      where: { institutionId: ctx.institution.id, status: "ACTIVE" },
      select: { id: true, user: { select: { displayName: true } } },
      orderBy: { user: { displayName: "asc" } },
    }),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { services, assets, memberships, departments };
}

async function assertOwnerInInstitution(ctx: AuthContext, membershipId?: string | null): Promise<void> {
  if (!membershipId) return;
  const membership = await prisma.membership.findFirst({
    where: { id: membershipId, institutionId: ctx.institution.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (!membership) throw new NotFoundError("The selected owner does not belong to this institution.");
}

function assertManagedStatus(status: EditorialStatus, action: string): void {
  if (status === "PUBLISHED") {
    throw new ConflictError(`A published entry cannot be ${action}; withdraw it through its media record instead.`);
  }
  if (status === "CANCELLED") {
    throw new ConflictError(`A cancelled entry cannot be ${action}.`);
  }
}

export async function createEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.manage");
  const input = parseInput(editorialEntrySchema, raw);

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  if (input.mediaAssetId) await findMediaAsset(ctx, input.mediaAssetId);
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, service?.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);
  await assertOwnerInInstitution(ctx, input.ownerMembershipId);

  return prisma.$transaction(async (tx) => {
    const entry = await tx.editorialEntry.create({
      data: {
        institutionId: ctx.institution.id,
        departmentId,
        serviceId: service?.id ?? null,
        mediaAssetId: input.mediaAssetId ?? null,
        ownerMembershipId: input.ownerMembershipId ?? null,
        title: input.title,
        brief: input.brief ?? null,
        channel: input.channel,
        status: "PLANNED",
        createdById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "editorial.planned",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Planned “${entry.title}” for ${entry.channel.toLowerCase()}`,
      metadata: { channel: entry.channel, departmentId },
    });
    return entry;
  });
}

export async function updateEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.manage");
  const input = parseInput(editorialEntryUpdateSchema, raw);
  const existing = await findEditorialEntry(ctx, input.entryId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "calendar entries",
  });
  if (existing.status === "CANCELLED") {
    throw new ConflictError("A cancelled entry cannot be edited.");
  }
  if (existing.status === "PUBLISHED") {
    throw new ConflictError("A published entry cannot be edited; correct it through its media record instead.");
  }
  if (input.channel !== existing.channel && existing.status === "SCHEDULED") {
    throw new ConflictError("Unschedule the entry before changing its channel.");
  }

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, service?.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);
  await assertOwnerInInstitution(ctx, input.ownerMembershipId);

  return prisma.$transaction(async (tx) => {
    const entry = await tx.editorialEntry.update({
      where: { id: existing.id },
      data: {
        title: input.title,
        brief: input.brief ?? null,
        channel: input.channel,
        serviceId: service?.id ?? null,
        departmentId,
        ownerMembershipId: input.ownerMembershipId ?? null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "editorial.updated",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Updated “${entry.title}”`,
      metadata: { channel: entry.channel, status: entry.status },
    });
    return entry;
  });
}

/**
 * Scheduling is the calendar's integrity gate: a slot must be in the future, and
 * a linked media asset must already be approved. An unapproved asset can be
 * planned, but it cannot hold a publication slot.
 */
export async function scheduleEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.manage");
  const input = parseInput(editorialScheduleSchema, raw);
  const existing = await findEditorialEntry(ctx, input.entryId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "calendar entries",
  });
  assertManagedStatus(existing.status, "scheduled");

  const scheduledFor = zonedInputToUtc(`${input.date}T${input.time}`, ctx.institution.timezone);
  if (!isFutureSlot(scheduledFor)) {
    throw new ConflictError("Choose a publication time in the future.");
  }

  if (existing.mediaAssetId) {
    const asset = await findMediaAsset(ctx, existing.mediaAssetId);
    if (asset.lifecycle !== "APPROVED") {
      throw new ConflictError(
        `“${asset.title}” is ${asset.lifecycle.toLowerCase()}, so it cannot hold a publication slot until it is approved.`,
      );
    }
  }

  const clash = await prisma.editorialEntry.findFirst({
    where: {
      institutionId: ctx.institution.id,
      channel: existing.channel,
      scheduledFor,
      id: { not: existing.id },
    },
    select: { id: true, title: true },
  });
  if (clash) {
    throw new ConflictError(`That ${existing.channel.toLowerCase()} slot is already taken by “${clash.title}”.`);
  }

  return prisma.$transaction(async (tx) => {
    let entry;
    try {
      entry = await tx.editorialEntry.update({
        where: { id: existing.id },
        data: { status: "SCHEDULED", scheduledFor },
      });
    } catch (error) {
      // The unique (institution, channel, scheduledFor) index is the race-safe
      // authority; the pre-check above only produces the readable message.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictError(`That ${existing.channel.toLowerCase()} slot was taken while you were scheduling.`);
      }
      throw error;
    }
    await recordActivity(tx, ctx, {
      action: existing.status === "SCHEDULED" ? "editorial.rescheduled" : "editorial.scheduled",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Scheduled “${entry.title}” for ${entry.channel.toLowerCase()}`,
      metadata: {
        channel: entry.channel,
        from: existing.scheduledFor ? existing.scheduledFor.toISOString() : null,
        to: scheduledFor.toISOString(),
      },
    });
    return entry;
  });
}

export async function unscheduleEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.manage");
  const input = parseInput(editorialEntryIdSchema, raw);
  const existing = await findEditorialEntry(ctx, input.entryId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "calendar entries",
  });
  if (existing.status !== "SCHEDULED") {
    throw new ConflictError("Only a scheduled entry can be returned to planning.");
  }

  return prisma.$transaction(async (tx) => {
    const entry = await tx.editorialEntry.update({
      where: { id: existing.id },
      data: { status: "PLANNED", scheduledFor: null },
    });
    await recordActivity(tx, ctx, {
      action: "editorial.unscheduled",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Returned “${entry.title}” to planning`,
      metadata: { previousSlot: existing.scheduledFor ? existing.scheduledFor.toISOString() : null },
    });
    return entry;
  });
}

export async function publishEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.publish");
  const input = parseInput(editorialEntryIdSchema, raw);
  const existing = await findEditorialEntry(ctx, input.entryId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "calendar entries",
  });
  if (existing.status !== "SCHEDULED") {
    throw new ConflictError("Only a scheduled entry can be published.");
  }
  if (existing.mediaAssetId) {
    const asset = await findMediaAsset(ctx, existing.mediaAssetId);
    if (asset.lifecycle !== "APPROVED") {
      throw new ConflictError(
        `“${asset.title}” is ${asset.lifecycle.toLowerCase()}, so this entry cannot be published.`,
      );
    }
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const entry = await tx.editorialEntry.update({
      where: { id: existing.id },
      data: { status: "PUBLISHED", publishedAt: now },
    });
    await recordActivity(tx, ctx, {
      action: "editorial.published",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Published “${entry.title}” on ${entry.channel.toLowerCase()}`,
      metadata: {
        channel: entry.channel,
        scheduledFor: existing.scheduledFor ? existing.scheduledFor.toISOString() : null,
        publishedAt: now.toISOString(),
        early: existing.scheduledFor ? existing.scheduledFor.getTime() > now.getTime() : false,
      },
    });
    return entry;
  });
}

export async function cancelEditorialEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "calendar.manage");
  const input = parseInput(editorialCancelSchema, raw);
  const existing = await findEditorialEntry(ctx, input.entryId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "calendar entries",
  });
  assertManagedStatus(existing.status, "cancelled");

  return prisma.$transaction(async (tx) => {
    const entry = await tx.editorialEntry.update({
      where: { id: existing.id },
      data: { status: "CANCELLED", cancelledAt: new Date(), decisionNote: input.reason },
    });
    await recordActivity(tx, ctx, {
      action: "editorial.cancelled",
      entityType: "editorial_entry",
      entityId: entry.id,
      summary: `Cancelled “${entry.title}”`,
      metadata: { reason: input.reason, previousStatus: existing.status },
    });
    return entry;
  });
}
