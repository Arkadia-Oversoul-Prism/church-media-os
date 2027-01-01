import { createHash } from "node:crypto";
import { Prisma, type MediaLifecycle, type MediaType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, can, isManager } from "@/lib/auth/policy";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from "@/lib/errors";
import { buildStorageKey, requireStorage } from "@/lib/storage";
import { zonedInputToUtc } from "@/lib/format";
import {
  mediaMetaSchema,
  mediaTransitionSchema,
  mediaUploadSchema,
  mediaVersionSchema,
  parseInput,
  requireUpload,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findMediaAsset, findService, resolveDepartmentForWrite } from "./guards";

export type MediaFilters = {
  q?: string;
  lifecycle?: MediaLifecycle | "ALL";
  mediaType?: MediaType | "ALL";
  serviceId?: string;
};

export async function listMedia(ctx: AuthContext, filters: MediaFilters = {}) {
  const where: Prisma.MediaAssetWhereInput = { institutionId: ctx.institution.id };
  if (filters.lifecycle && filters.lifecycle !== "ALL") where.lifecycle = filters.lifecycle;
  if (filters.mediaType && filters.mediaType !== "ALL") where.mediaType = filters.mediaType;
  if (filters.serviceId) where.serviceId = filters.serviceId;
  if (filters.q) {
    where.OR = [
      { title: { contains: filters.q, mode: "insensitive" } },
      { originalFilename: { contains: filters.q, mode: "insensitive" } },
      { description: { contains: filters.q, mode: "insensitive" } },
      { tags: { has: filters.q } },
    ];
  }

  return prisma.mediaAsset.findMany({
    where,
    include: {
      service: { select: { id: true, title: true, startsAt: true } },
      uploadedBy: { select: { displayName: true } },
      _count: { select: { versions: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function listMediaOptions(ctx: AuthContext) {
  return prisma.mediaAsset.findMany({
    where: { institutionId: ctx.institution.id },
    select: { id: true, title: true, lifecycle: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function getMediaDetail(ctx: AuthContext, id: string) {
  const asset = await prisma.mediaAsset.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      department: true,
      service: { select: { id: true, title: true, startsAt: true } },
      uploadedBy: { select: { displayName: true } },
      approvedBy: { select: { displayName: true } },
      versions: {
        include: { createdBy: { select: { displayName: true } } },
        orderBy: { versionNumber: "desc" },
      },
      reviews: {
        include: { reviewer: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
      },
      archives: { select: { id: true, title: true, referenceCode: true } },
      postProductionRuns: {
        select: { id: true, state: true, signedOffVersionNumber: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });
  if (!asset) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "media", entityId: asset.id },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return { ...asset, activity };
}

async function storeFile(ctx: AuthContext, file: File) {
  const storage = requireStorage();
  const key = buildStorageKey(ctx.institution.id, file.name);
  const buffer = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(buffer).digest("hex");

  await storage.put({ key, data: buffer, contentType: file.type || "application/octet-stream" });
  const written = await storage.stat(key);
  if (!written) {
    throw new ServiceUnavailableError("The storage write could not be verified. The record was not created.");
  }

  return {
    key,
    checksum,
    sizeBytes: buffer.length,
    mimeType: file.type || "application/octet-stream",
    filename: file.name,
  };
}

export async function registerMedia(ctx: AuthContext, raw: Record<string, unknown>, file: File | null) {
  assertPermission(ctx.membership.role, "media.create");
  const input = parseInput(mediaUploadSchema, raw);
  const upload = requireUpload(file, "media file");

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, service?.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  const stored = await storeFile(ctx, upload);

  try {
    return await prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.create({
        data: {
          institutionId: ctx.institution.id,
          serviceId: service?.id ?? null,
          departmentId,
          title: input.title,
          originalFilename: stored.filename,
          mediaType: input.mediaType,
          description: input.description ?? null,
          eventDate: input.eventDate ? zonedInputToUtc(`${input.eventDate}T12:00`) : service?.startsAt ?? null,
          uploadedById: ctx.user.id,
          lifecycle: "ORIGINAL",
          tags: input.tags,
          storageKey: stored.key,
          checksum: stored.checksum,
          sizeBytes: stored.sizeBytes,
          mimeType: stored.mimeType,
          isDemo: ctx.institution.isDemo,
        },
      });
      await tx.mediaVersion.create({
        data: {
          institutionId: ctx.institution.id,
          mediaAssetId: asset.id,
          versionNumber: 1,
          storageKey: stored.key,
          filename: stored.filename,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          note: "Original upload",
          isOriginal: true,
          createdById: ctx.user.id,
        },
      });
      await recordActivity(tx, ctx, {
        action: "media.registered",
        entityType: "media",
        entityId: asset.id,
        summary: `Registered media “${asset.title}”`,
        metadata: { mediaType: asset.mediaType, serviceId: asset.serviceId, sizeBytes: asset.sizeBytes },
      });
      return asset;
    });
  } catch (error) {
    await requireStorage().remove(stored.key);
    throw error;
  }
}

export async function addMediaVersion(ctx: AuthContext, raw: Record<string, unknown>, file: File | null) {
  assertPermission(ctx.membership.role, "media.create");
  const input = parseInput(mediaVersionSchema, raw);
  const asset = await findMediaAsset(ctx, input.mediaAssetId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, asset.departmentId, {
    resourceLabel: "media assets",
  });

  if (asset.lifecycle === "ARCHIVED") {
    throw new ConflictError("Archived media cannot receive new versions.");
  }
  if (!isManager(ctx.membership.role) && asset.uploadedById !== ctx.user.id && ctx.membership.role !== "DEPARTMENT_LEAD") {
    throw new ForbiddenError("Only the uploader or a department lead can add a version.");
  }

  const upload = requireUpload(file, "media file");
  const stored = await storeFile(ctx, upload);

  try {
    return await prisma.$transaction(async (tx) => {
      const latest = await tx.mediaVersion.aggregate({
        where: { mediaAssetId: asset.id },
        _max: { versionNumber: true },
      });
      const versionNumber = (latest._max.versionNumber ?? 0) + 1;

      const version = await tx.mediaVersion.create({
        data: {
          institutionId: ctx.institution.id,
          mediaAssetId: asset.id,
          versionNumber,
          storageKey: stored.key,
          filename: stored.filename,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          note: input.note ?? null,
          isOriginal: false,
          createdById: ctx.user.id,
        },
      });

      const needsReview = asset.lifecycle === "APPROVED" || asset.lifecycle === "PUBLISHED";

      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          storageKey: stored.key,
          checksum: stored.checksum,
          sizeBytes: stored.sizeBytes,
          mimeType: stored.mimeType,
          ...(needsReview
            ? {
                lifecycle: "REVIEW" as const,
                publishingStatus: "UNPUBLISHED" as const,
                approvedById: null,
                approvedAt: null,
                publishedAt: null,
              }
            : {}),
        },
      });

      await recordActivity(tx, ctx, {
        action: "media.version_added",
        entityType: "media",
        entityId: asset.id,
        summary: `Added version ${versionNumber} of “${asset.title}”`,
        metadata: { versionNumber, reenteredReview: needsReview },
      });

      return version;
    });
  } catch (error) {
    await requireStorage().remove(stored.key);
    throw error;
  }
}

const TRANSITIONS: Record<MediaLifecycle, MediaLifecycle[]> = {
  ORIGINAL: ["REVIEW", "ARCHIVED"],
  // REVIEW -> ORIGINAL is a recorded "changes requested" decision: the asset returns
  // to its author and a new version must be submitted before it can be approved.
  REVIEW: ["APPROVED", "ORIGINAL", "ARCHIVED"],
  APPROVED: ["PUBLISHED", "ARCHIVED"],
  PUBLISHED: ["ARCHIVED"],
  ARCHIVED: [],
};

const MIN_CHANGES_RATIONALE = 10;

function isReviewDecision(from: MediaLifecycle, to: MediaLifecycle): boolean {
  return from === "REVIEW" && (to === "APPROVED" || to === "ORIGINAL");
}

export async function transitionMedia(ctx: AuthContext, raw: Record<string, unknown>) {
  const input = parseInput(mediaTransitionSchema, raw);
  const asset = await findMediaAsset(ctx, input.mediaAssetId);

  const allowed = TRANSITIONS[asset.lifecycle];
  if (!allowed.includes(input.to)) {
    throw new ConflictError(
      `A media asset in ${asset.lifecycle.toLowerCase()} cannot move directly to ${input.to.toLowerCase()}.`,
    );
  }

  const decision = isReviewDecision(asset.lifecycle, input.to);

  const permission = decision
    ? "media.approve"
    : input.to === "REVIEW"
      ? "media.review"
      : input.to === "PUBLISHED"
        ? "media.publish"
        : "media.archive";

  assertPermission(ctx.membership.role, permission);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, asset.departmentId, {
    resourceLabel: "media assets",
  });

  if (decision && input.to === "ORIGINAL") {
    const rationale = input.rationale?.trim() ?? "";
    if (rationale.length < MIN_CHANGES_RATIONALE) {
      throw new AppError("Explain what must change before this asset can be approved.", {
        status: 422,
        code: "VALIDATION",
        fieldErrors: {
          rationale: [`Give the author at least ${MIN_CHANGES_RATIONALE} characters of guidance.`],
        },
      });
    }
  }

  if (input.to === "REVIEW" && !isManager(ctx.membership.role)) {
    const isUploader = asset.uploadedById === ctx.user.id;
    const isLead = ctx.membership.role === "DEPARTMENT_LEAD" && can(ctx.membership.role, permission);
    if (!isUploader && !isLead) {
      throw new ForbiddenError("Only the uploader or a department lead can submit this asset for review.");
    }
  }

  return prisma.$transaction(async (tx) => {
    const now = new Date();

    if (decision) {
      const reviewed = await tx.mediaVersion.findFirst({
        where: { mediaAssetId: asset.id },
        orderBy: { versionNumber: "desc" },
        select: { id: true, versionNumber: true },
      });
      if (!reviewed) {
        throw new ConflictError("This asset has no stored version to review.");
      }

      // Optimistic guard: the decision only lands if the asset is still awaiting review,
      // so two reviewers cannot both record an approval.
      const guarded = await tx.mediaAsset.updateMany({
        where: { id: asset.id, institutionId: ctx.institution.id, lifecycle: "REVIEW" },
        data:
          input.to === "APPROVED"
            ? { lifecycle: "APPROVED", approvedById: ctx.user.id, approvedAt: now }
            : { lifecycle: "ORIGINAL", approvedById: null, approvedAt: null, publishedAt: null },
      });
      if (guarded.count !== 1) {
        throw new ConflictError("This asset was already decided. Reload before recording another decision.");
      }

      const review = await tx.mediaReview.create({
        data: {
          institutionId: ctx.institution.id,
          mediaAssetId: asset.id,
          mediaVersionId: reviewed.id,
          versionNumber: reviewed.versionNumber,
          reviewerId: ctx.user.id,
          decision: input.to === "APPROVED" ? "APPROVED" : "CHANGES_REQUESTED",
          rationale: input.rationale ?? null,
        },
      });

      await recordActivity(tx, ctx, {
        action: input.to === "APPROVED" ? "media.approved" : "media.changes_requested",
        entityType: "media",
        entityId: asset.id,
        summary:
          input.to === "APPROVED"
            ? `Approved version ${reviewed.versionNumber} of “${asset.title}”`
            : `Requested changes to version ${reviewed.versionNumber} of “${asset.title}”`,
        metadata: {
          reviewId: review.id,
          from: asset.lifecycle,
          to: input.to,
          decision: review.decision,
          versionNumber: reviewed.versionNumber,
          rationale: input.rationale ?? null,
          // Recorded, not blocked: a single-operator institution must still be able to
          // approve its own work. The review row keeps the fact visible and auditable.
          reviewerIsUploader: asset.uploadedById === ctx.user.id,
        },
      });

      return tx.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    }

    const updated = await tx.mediaAsset.update({
      where: { id: asset.id },
      data: {
        lifecycle: input.to,
        ...(input.to === "PUBLISHED" ? { publishedAt: now, publishingStatus: "PUBLISHED" as const } : {}),
        ...(input.to === "ARCHIVED"
          ? {
              archivedAt: now,
              publishingStatus:
                asset.lifecycle === "PUBLISHED" ? ("WITHDRAWN" as const) : asset.publishingStatus,
            }
          : {}),
      },
    });
    await recordActivity(tx, ctx, {
      action: `media.${input.to.toLowerCase()}`,
      entityType: "media",
      entityId: asset.id,
      summary: `Moved “${asset.title}” from ${asset.lifecycle.toLowerCase()} to ${input.to.toLowerCase()}`,
      metadata: { from: asset.lifecycle, to: input.to },
    });
    return updated;
  });
}

export async function updateMediaMeta(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "media.create");
  const input = parseInput(mediaMetaSchema, raw);
  const asset = await findMediaAsset(ctx, input.mediaAssetId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, asset.departmentId, {
    resourceLabel: "media assets",
  });

  if (!isManager(ctx.membership.role) && asset.uploadedById !== ctx.user.id && ctx.membership.role !== "DEPARTMENT_LEAD") {
    throw new ForbiddenError("Only the uploader or a department lead can edit this record.");
  }

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.mediaAsset.update({
      where: { id: asset.id },
      data: {
        title: input.title,
        description: input.description ?? null,
        serviceId: service?.id ?? null,
        eventDate: input.eventDate ? zonedInputToUtc(`${input.eventDate}T12:00`) : asset.eventDate,
        tags: input.tags,
      },
    });
    await recordActivity(tx, ctx, {
      action: "media.metadata_updated",
      entityType: "media",
      entityId: asset.id,
      summary: `Updated media record “${updated.title}”`,
    });
    return updated;
  });
}

export async function getMediaVersionFile(ctx: AuthContext, versionId: string) {
  assertPermission(ctx.membership.role, "media.read");
  const version = await prisma.mediaVersion.findFirst({
    where: { id: versionId, institutionId: ctx.institution.id },
    include: { mediaAsset: { select: { id: true, title: true, lifecycle: true } } },
  });
  if (!version) throw new NotFoundError("Media file not found.");

  const storage = requireStorage();
  const object = await storage.get(version.storageKey);
  if (!object) throw new NotFoundError("The stored file is no longer available.");

  return { version, object };
}
