import { createHash } from "node:crypto";
import { Prisma, type ArchiveCategory } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission } from "@/lib/auth/policy";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import { buildStorageKey, requireStorage } from "@/lib/storage";
import { archiveInputSchema, parseInput } from "@/lib/validation/schemas";
import { findService } from "./guards";

export type ArchiveFilters = {
  q?: string;
  category?: ArchiveCategory | "ALL";
  year?: string;
};

export async function searchArchive(ctx: AuthContext, filters: ArchiveFilters = {}) {
  const where: Prisma.ArchiveRecordWhereInput = { institutionId: ctx.institution.id };
  if (filters.category && filters.category !== "ALL") where.category = filters.category;
  if (filters.year && /^\d{4}$/.test(filters.year)) {
    where.recordDate = {
      gte: new Date(`${filters.year}-01-01T00:00:00.000Z`),
      lt: new Date(`${Number(filters.year) + 1}-01-01T00:00:00.000Z`),
    };
  }
  if (filters.q) {
    where.OR = [
      { title: { contains: filters.q, mode: "insensitive" } },
      { description: { contains: filters.q, mode: "insensitive" } },
      { referenceCode: { contains: filters.q, mode: "insensitive" } },
      { tags: { has: filters.q } },
    ];
  }

  return prisma.archiveRecord.findMany({
    where,
    include: {
      service: { select: { id: true, title: true } },
      mediaAsset: { select: { id: true, title: true } },
      createdBy: { select: { displayName: true } },
    },
    orderBy: { recordDate: "desc" },
    take: 200,
  });
}

export async function getArchiveDetail(ctx: AuthContext, id: string) {
  const record = await prisma.archiveRecord.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      service: { select: { id: true, title: true, startsAt: true } },
      mediaAsset: { select: { id: true, title: true, lifecycle: true } },
      createdBy: { select: { displayName: true } },
    },
  });
  if (!record) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "archive", entityId: record.id },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  return { ...record, activity };
}

export async function listArchiveYears(ctx: AuthContext): Promise<number[]> {
  const rows = await prisma.archiveRecord.findMany({
    where: { institutionId: ctx.institution.id },
    select: { recordDate: true },
    orderBy: { recordDate: "desc" },
    take: 1000,
  });
  const years = new Set(rows.map((row) => row.recordDate.getUTCFullYear()));
  return [...years].sort((a, b) => b - a);
}

export async function createArchiveRecord(
  ctx: AuthContext,
  raw: Record<string, unknown>,
  file: File | null,
) {
  assertPermission(ctx.membership.role, "archive.create");
  const input = parseInput(archiveInputSchema, raw);

  if (input.serviceId) await findService(ctx, input.serviceId);
  if (input.mediaAssetId) {
    const media = await prisma.mediaAsset.findFirst({
      where: { id: input.mediaAssetId, institutionId: ctx.institution.id },
      select: { id: true },
    });
    if (!media) throw new NotFoundError("Media asset not found in this institution.");
  }

  let stored: { key: string; checksum: string; sizeBytes: number; mimeType: string; filename: string } | null = null;

  if (file && file.size > 0) {
    const storage = requireStorage();
    const key = buildStorageKey(ctx.institution.id, file.name);
    const buffer = Buffer.from(await file.arrayBuffer());
    const checksum = createHash("sha256").update(buffer).digest("hex");
    await storage.put({ key, data: buffer, contentType: file.type || "application/octet-stream" });
    const written = await storage.stat(key);
    if (!written) {
      throw new ConflictError("The archive file could not be stored. No archive record was created.");
    }
    stored = {
      key,
      checksum,
      sizeBytes: buffer.length,
      mimeType: file.type || "application/octet-stream",
      filename: file.name,
    };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const record = await tx.archiveRecord.create({
        data: {
          institutionId: ctx.institution.id,
          title: input.title,
          description: input.description ?? null,
          category: input.category,
          recordDate: zonedInputToUtc(`${input.recordDate}T12:00`),
          tags: input.tags,
          referenceCode: input.referenceCode ?? null,
          serviceId: input.serviceId ?? null,
          mediaAssetId: input.mediaAssetId ?? null,
          storageKey: stored?.key ?? null,
          filename: stored?.filename ?? null,
          mimeType: stored?.mimeType ?? null,
          sizeBytes: stored?.sizeBytes ?? null,
          checksum: stored?.checksum ?? null,
          createdById: ctx.user.id,
          isDemo: ctx.institution.isDemo,
        },
      });
      await recordActivity(tx, ctx, {
        action: "archive.created",
        entityType: "archive",
        entityId: record.id,
        summary: `Archived “${record.title}” (${record.category.replaceAll("_", " ").toLowerCase()})`,
        metadata: { hasFile: Boolean(stored), category: record.category },
      });
      return record;
    });
  } catch (error) {
    if (stored) await requireStorage().remove(stored.key);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("An archive record with that reference code already exists.");
    }
    throw error;
  }
}

export async function getArchiveFile(ctx: AuthContext, id: string) {
  const record = await prisma.archiveRecord.findFirst({
    where: { id, institutionId: ctx.institution.id },
  });
  if (!record || !record.storageKey) throw new NotFoundError("Archived file not found.");

  const storage = requireStorage();
  const object = await storage.get(record.storageKey);
  if (!object) throw new NotFoundError("The archived file is no longer available in storage.");

  return { record, object };
}
