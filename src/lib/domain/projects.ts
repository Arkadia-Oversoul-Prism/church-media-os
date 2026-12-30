import type { Prisma, ProjectDeliverableState, ProjectStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission, isWithinDepartmentScope } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import {
  parseInput,
  projectBriefSchema,
  projectCreateSchema,
  projectDeliverableSchema,
  projectDeliverableTransitionSchema,
  projectTransitionSchema,
  projectUpdateSchema,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findDeliverable, findMembership, findProject, resolveDepartmentForWrite } from "./guards";

export type ProjectFilters = {
  status?: ProjectStatus | "ALL";
  departmentId?: string;
  mine?: boolean;
};

/** A project may only move along these edges. Anything else is refused, not silently ignored. */
export const PROJECT_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  DRAFT: ["PLANNED", "CANCELLED"],
  PLANNED: ["IN_PRODUCTION", "CANCELLED"],
  IN_PRODUCTION: ["IN_REVIEW", "CANCELLED"],
  IN_REVIEW: ["IN_PRODUCTION", "COMPLETE", "CANCELLED"],
  COMPLETE: [],
  CANCELLED: [],
};

/**
 * A deliverable is delivered with evidence and accepted by someone other than the
 * person who delivered it, so acceptance is a second pair of eyes rather than a
 * self-certification.
 */
export const DELIVERABLE_TRANSITIONS: Record<ProjectDeliverableState, ProjectDeliverableState[]> = {
  PLANNED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: [],
  CANCELLED: [],
};

const TERMINAL_PROJECT_STATUSES: ProjectStatus[] = ["COMPLETE", "CANCELLED"];

const OPEN_DELIVERABLE_STATES: ProjectDeliverableState[] = ["PLANNED", "IN_PROGRESS"];
const SATISFIED_DELIVERABLE_STATES: ProjectDeliverableState[] = ["DELIVERED", "ACCEPTED"];

function assertProjectWritable(ctx: AuthContext, project: { status: ProjectStatus; departmentId: string | null }): void {
  if (TERMINAL_PROJECT_STATUSES.includes(project.status)) {
    throw new ConflictError(
      `“${project.status.toLowerCase()}” projects are closed to changes. Open a new project instead.`,
    );
  }
  if (!isWithinDepartmentScope(ctx.membership.role, ctx.membership.departmentId, project.departmentId)) {
    throw new ForbiddenError("You can only manage projects within your own department.");
  }
}

export async function listProjects(ctx: AuthContext, filters: ProjectFilters = {}) {
  const where: Prisma.ProjectWhereInput = { institutionId: ctx.institution.id };
  if (filters.status && filters.status !== "ALL") where.status = filters.status;
  if (filters.departmentId) where.departmentId = filters.departmentId;
  if (filters.mine) where.ownerMembershipId = ctx.membership.id;

  return prisma.project.findMany({
    where,
    include: {
      department: { select: { id: true, name: true } },
      owner: { include: { user: { select: { displayName: true } } } },
      briefs: { orderBy: { version: "desc" }, take: 1, select: { version: true, createdAt: true } },
      _count: { select: { deliverables: true, tasks: true } },
    },
    orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
    take: 300,
  });
}

export async function getProjectDetail(ctx: AuthContext, id: string) {
  const project = await prisma.project.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      department: { select: { id: true, name: true } },
      owner: { include: { user: { select: { displayName: true } } } },
      createdBy: { select: { displayName: true } },
      briefs: {
        include: { writtenBy: { select: { displayName: true } } },
        orderBy: { version: "desc" },
      },
      deliverables: {
        include: {
          mediaAsset: { select: { id: true, title: true, lifecycle: true } },
          deliveredBy: { select: { displayName: true } },
          acceptedBy: { select: { displayName: true } },
        },
        orderBy: [{ state: "asc" }, { createdAt: "asc" }],
      },
      tasks: {
        select: { id: true, title: true, status: true, priority: true, dueAt: true },
        orderBy: [{ status: "asc" }, { dueAt: "asc" }],
      },
    },
  });
  if (!project) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "project", entityId: project.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return { ...project, activity };
}

export async function createProject(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.create");
  const parsed = parseInput(projectCreateSchema, input);
  const timeZone = ctx.institution.timezone;

  const departmentId = resolveDepartmentForWrite(ctx, parsed.departmentId ?? null);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);
  if (parsed.ownerMembershipId) await findMembership(ctx, parsed.ownerMembershipId);

  const duplicate = await prisma.project.findFirst({
    where: { institutionId: ctx.institution.id, code: { equals: parsed.code, mode: "insensitive" } },
    select: { id: true, code: true },
  });
  if (duplicate) throw new ConflictError(`Project code “${duplicate.code}” is already in use.`);

  return prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        institutionId: ctx.institution.id,
        code: parsed.code.toUpperCase(),
        title: parsed.title,
        summary: parsed.summary ?? null,
        departmentId,
        ownerMembershipId: parsed.ownerMembershipId ?? null,
        startsAt: parsed.startsAt ? zonedInputToUtc(parsed.startsAt, timeZone) : null,
        dueAt: parsed.dueAt ? zonedInputToUtc(parsed.dueAt, timeZone) : null,
        createdById: ctx.user.id,
      },
    });
    await recordActivity(tx, ctx, {
      action: "project.created",
      entityType: "project",
      entityId: project.id,
      summary: `Project ${project.code} “${project.title}” created.`,
      metadata: { code: project.code, departmentId },
    });
    return project;
  });
}

export async function updateProject(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.manage");
  const parsed = parseInput(projectUpdateSchema, input);
  const project = await findProject(ctx, parsed.projectId);
  assertProjectWritable(ctx, project);
  if (parsed.ownerMembershipId) await findMembership(ctx, parsed.ownerMembershipId);
  const timeZone = ctx.institution.timezone;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: project.id },
      data: {
        title: parsed.title,
        summary: parsed.summary ?? null,
        ownerMembershipId: parsed.ownerMembershipId ?? null,
        startsAt: parsed.startsAt ? zonedInputToUtc(parsed.startsAt, timeZone) : null,
        dueAt: parsed.dueAt ? zonedInputToUtc(parsed.dueAt, timeZone) : null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "project.updated",
      entityType: "project",
      entityId: project.id,
      summary: `Project ${project.code} details updated.`,
    });
    return updated;
  });
}

/**
 * Briefs are append-only revisions. A revision records what was asked for at the
 * time it was written; editing the previous row would destroy the record of what
 * the team was actually working to.
 */
export async function writeBrief(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.manage");
  const parsed = parseInput(projectBriefSchema, input);
  const project = await findProject(ctx, parsed.projectId);
  assertProjectWritable(ctx, project);

  const latest = await prisma.creativeBrief.findFirst({
    where: { projectId: project.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const version = (latest?.version ?? 0) + 1;

  return prisma.$transaction(async (tx) => {
    const brief = await tx.creativeBrief.create({
      data: {
        institutionId: ctx.institution.id,
        projectId: project.id,
        version,
        objective: parsed.objective,
        audience: parsed.audience,
        keyMessage: parsed.keyMessage,
        constraints: parsed.constraints ?? null,
        references: parsed.references ?? null,
        writtenById: ctx.user.id,
      },
    });
    await recordActivity(tx, ctx, {
      action: "project.brief_written",
      entityType: "project",
      entityId: project.id,
      summary: `Brief revision ${version} recorded for ${project.code}.`,
      metadata: { version },
    });
    return brief;
  });
}

export async function addDeliverable(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.manage");
  const parsed = parseInput(projectDeliverableSchema, input);
  const project = await findProject(ctx, parsed.projectId);
  assertProjectWritable(ctx, project);
  const timeZone = ctx.institution.timezone;

  return prisma.$transaction(async (tx) => {
    const deliverable = await tx.projectDeliverable.create({
      data: {
        institutionId: ctx.institution.id,
        projectId: project.id,
        kind: parsed.kind,
        title: parsed.title,
        quantity: parsed.quantity,
        dueAt: parsed.dueAt ? zonedInputToUtc(parsed.dueAt, timeZone) : null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "project.deliverable_added",
      entityType: "project",
      entityId: project.id,
      summary: `Deliverable “${deliverable.title}” added to ${project.code}.`,
      metadata: { deliverableId: deliverable.id, kind: deliverable.kind },
    });
    return deliverable;
  });
}

export async function transitionDeliverable(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.manage");
  const parsed = parseInput(projectDeliverableTransitionSchema, input);
  const deliverable = await findDeliverable(ctx, parsed.deliverableId);
  const project = await findProject(ctx, deliverable.projectId);
  assertProjectWritable(ctx, project);

  const allowed = DELIVERABLE_TRANSITIONS[deliverable.state];
  if (!allowed.includes(parsed.to)) {
    throw new ConflictError(
      `A deliverable that is ${deliverable.state.toLowerCase()} cannot become ${parsed.to.toLowerCase()}.`,
    );
  }

  const data: Prisma.ProjectDeliverableUpdateInput = { state: parsed.to };

  if (parsed.to === "DELIVERED") {
    if (!parsed.mediaAssetId && !parsed.deliveryNote) {
      throw new ConflictError("Record the delivered asset or a note describing what was delivered.");
    }
    if (parsed.mediaAssetId) {
      const asset = await prisma.mediaAsset.findFirst({
        where: { id: parsed.mediaAssetId, institutionId: ctx.institution.id },
        select: { id: true },
      });
      if (!asset) throw new NotFoundError("Media asset not found in this institution.");
      data.mediaAsset = { connect: { id: asset.id } };
    }
    data.deliveryNote = parsed.deliveryNote ?? null;
    data.deliveredAt = new Date();
    data.deliveredBy = { connect: { id: ctx.user.id } };
  }

  if (parsed.to === "ACCEPTED") {
    if (deliverable.deliveredById && deliverable.deliveredById === ctx.user.id) {
      throw new ConflictError("The person who delivered this record cannot also accept it.");
    }
    data.acceptedAt = new Date();
    data.acceptedBy = { connect: { id: ctx.user.id } };
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.projectDeliverable.update({ where: { id: deliverable.id }, data });
    await recordActivity(tx, ctx, {
      action: "project.deliverable_transitioned",
      entityType: "project",
      entityId: project.id,
      summary: `Deliverable “${deliverable.title}” moved ${deliverable.state} → ${parsed.to}.`,
      metadata: { deliverableId: deliverable.id, from: deliverable.state, to: parsed.to },
    });
    return updated;
  });
}

export async function transitionProject(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "project.manage");
  const parsed = parseInput(projectTransitionSchema, input);
  const project = await findProject(ctx, parsed.projectId);
  if (!isWithinDepartmentScope(ctx.membership.role, ctx.membership.departmentId, project.departmentId)) {
    throw new ForbiddenError("You can only manage projects within your own department.");
  }
  if (TERMINAL_PROJECT_STATUSES.includes(project.status)) {
    throw new ConflictError(`Project ${project.code} is ${project.status.toLowerCase()} and cannot move again.`);
  }
  if (!PROJECT_TRANSITIONS[project.status].includes(parsed.to)) {
    throw new ConflictError(`A project that is ${project.status.toLowerCase()} cannot become ${parsed.to.toLowerCase()}.`);
  }

  const data: Prisma.ProjectUpdateInput = { status: parsed.to };

  if (parsed.to === "PLANNED") {
    const briefCount = await prisma.creativeBrief.count({ where: { projectId: project.id } });
    if (briefCount === 0) {
      throw new ConflictError("Write a creative brief before planning the project.");
    }
    const deliverableCount = await prisma.projectDeliverable.count({ where: { projectId: project.id } });
    if (deliverableCount === 0) {
      throw new ConflictError("List at least one deliverable before planning the project.");
    }
  }

  if (parsed.to === "IN_PRODUCTION" && !project.startsAt) {
    data.startsAt = new Date();
  }

  if (parsed.to === "COMPLETE") {
    const open = await prisma.projectDeliverable.count({
      where: { projectId: project.id, state: { in: OPEN_DELIVERABLE_STATES } },
    });
    if (open > 0) {
      throw new ConflictError(`${open} deliverable${open === 1 ? " is" : "s are"} still open, so the project cannot complete.`);
    }
    const satisfied = await prisma.projectDeliverable.count({
      where: { projectId: project.id, state: { in: SATISFIED_DELIVERABLE_STATES } },
    });
    if (satisfied === 0) {
      throw new ConflictError("Deliver something before completing the project.");
    }
    data.completedAt = new Date();
  }

  if (parsed.to === "CANCELLED") {
    const reason = parsed.reason?.trim() ?? "";
    if (reason.length < 10) {
      throw new ConflictError("Give a cancellation reason of at least 10 characters.");
    }
    data.cancelledAt = new Date();
    data.cancellationReason = reason;
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({ where: { id: project.id }, data });
    await recordActivity(tx, ctx, {
      action: "project.transitioned",
      entityType: "project",
      entityId: project.id,
      summary: `Project ${project.code} moved ${project.status} → ${parsed.to}.`,
      metadata: { from: project.status, to: parsed.to, reason: parsed.reason ?? null },
    });
    return updated;
  });
}
