import type { Prisma, ServiceStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission } from "@/lib/auth/policy";
import { ForbiddenError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import { parseInput, serviceInputSchema, serviceNoteSchema } from "@/lib/validation/schemas";
import { assertDepartmentExists, findService, resolveDepartmentForWrite } from "./guards";

export type ServiceListFilters = {
  q?: string;
  status?: ServiceStatus | "ALL";
  scope?: "upcoming" | "past" | "all";
};

export async function listServices(ctx: AuthContext, filters: ServiceListFilters = {}) {
  const where: Prisma.ServiceWhereInput = { institutionId: ctx.institution.id };

  if (filters.status && filters.status !== "ALL") where.status = filters.status;
  if (filters.scope === "upcoming") where.startsAt = { gte: new Date() };
  if (filters.scope === "past") where.startsAt = { lt: new Date() };
  if (filters.q) {
    where.OR = [
      { title: { contains: filters.q, mode: "insensitive" } },
      { venue: { contains: filters.q, mode: "insensitive" } },
    ];
  }

  return prisma.service.findMany({
    where,
    include: {
      department: true,
      tasks: { select: { status: true } },
      _count: { select: { assignments: true, equipment: true, media: true, incidents: true } },
    },
    orderBy: { startsAt: filters.scope === "past" ? "desc" : "asc" },
    take: 200,
  });
}

export async function listServiceOptions(ctx: AuthContext) {
  return prisma.service.findMany({
    where: { institutionId: ctx.institution.id },
    select: { id: true, title: true, startsAt: true, status: true, departmentId: true },
    orderBy: { startsAt: "desc" },
    take: 100,
  });
}

export async function getServiceDetail(ctx: AuthContext, id: string) {
  const service = await prisma.service.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      department: true,
      createdBy: { select: { displayName: true } },
      tasks: {
        include: {
          department: true,
          assigneeMembership: { include: { user: { select: { displayName: true } } } },
          assigneeVolunteer: true,
        },
        orderBy: [{ status: "asc" }, { dueAt: "asc" }],
      },
      assignments: {
        include: {
          volunteer: { include: { department: true, skills: true } },
        },
        orderBy: { position: "asc" },
      },
      equipment: { include: { equipment: true }, orderBy: { createdAt: "asc" } },
      media: { include: { uploadedBy: { select: { displayName: true } } }, orderBy: { createdAt: "desc" } },
      incidents: {
        include: { equipment: true, reportedBy: { select: { displayName: true } } },
        orderBy: { occurredAt: "desc" },
      },
      serviceNotes: {
        include: { author: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!service) return null;

  const activity = await prisma.activityEvent.findMany({
    where: {
      institutionId: ctx.institution.id,
      OR: [
        { entityType: "service", entityId: service.id },
        { entityType: "task", entityId: { in: service.tasks.map((task) => task.id) } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return { ...service, activity };
}

export type ServiceDetail = NonNullable<Awaited<ReturnType<typeof getServiceDetail>>>;

export async function createService(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "service.create");
  const input = parseInput(serviceInputSchema, raw);

  if (input.departmentId) await assertDepartmentExists(ctx, input.departmentId);
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  const startsAt = zonedInputToUtc(`${input.date}T${input.time}`, ctx.institution.timezone);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);

  const service = await prisma.$transaction(async (tx) => {
    const created = await tx.service.create({
      data: {
        institutionId: ctx.institution.id,
        departmentId,
        title: input.title,
        description: input.description ?? null,
        startsAt,
        endsAt,
        venue: input.venue,
        status: input.status,
        createdById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "service.created",
      entityType: "service",
      entityId: created.id,
      summary: `Created service “${created.title}”`,
      metadata: { startsAt: created.startsAt.toISOString(), venue: created.venue },
    });
    return created;
  });

  return service;
}

export async function updateService(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "service.update");
  const serviceId = String(raw.serviceId ?? "");
  const existing = await findService(ctx, serviceId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "services",
  });

  const input = parseInput(serviceInputSchema, raw);
  if (input.departmentId) await assertDepartmentExists(ctx, input.departmentId);

  let departmentId = existing.departmentId;
  if (ctx.membership.role === "DEPARTMENT_LEAD") {
    departmentId = resolveDepartmentForWrite(ctx, input.departmentId ?? existing.departmentId);
  } else if (input.departmentId !== undefined) {
    departmentId = input.departmentId ?? null;
  }

  const startsAt = zonedInputToUtc(`${input.date}T${input.time}`, ctx.institution.timezone);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.service.update({
      where: { id: existing.id },
      data: {
        departmentId,
        title: input.title,
        description: input.description ?? null,
        startsAt,
        endsAt,
        venue: input.venue,
        status: input.status,
      },
    });
    await recordActivity(tx, ctx, {
      action: "service.updated",
      entityType: "service",
      entityId: updated.id,
      summary: `Updated service “${updated.title}”`,
      metadata: { status: updated.status },
    });
    return updated;
  });
}

export async function addServiceNote(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "service.update");
  const input = parseInput(serviceNoteSchema, raw);
  const service = await findService(ctx, input.serviceId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, service.departmentId, {
    resourceLabel: "service notes",
  });

  return prisma.$transaction(async (tx) => {
    const note = await tx.serviceNote.create({
      data: {
        institutionId: ctx.institution.id,
        serviceId: service.id,
        authorId: ctx.user.id,
        body: input.body,
      },
    });
    await recordActivity(tx, ctx, {
      action: "service.note_added",
      entityType: "service",
      entityId: service.id,
      summary: `Added a note to “${service.title}”`,
    });
    return note;
  });
}

export async function requireServiceAccess(ctx: AuthContext, serviceId: string) {
  const service = await findService(ctx, serviceId);
  if (
    ctx.membership.role === "DEPARTMENT_LEAD" &&
    service.departmentId &&
    service.departmentId !== ctx.membership.departmentId
  ) {
    throw new ForbiddenError("This service belongs to another department.");
  }
  return service;
}
