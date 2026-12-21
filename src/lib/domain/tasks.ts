import type { Prisma, TaskPriority, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, can } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import { parseInput, taskInputSchema, taskNoteSchema, taskStatusSchema, taskUpdateSchema } from "@/lib/validation/schemas";
import { assertDepartmentExists, departmentOfTask, findService, findTask, resolveDepartmentForWrite } from "./guards";

export type TaskFilters = {
  status?: TaskStatus | "ALL";
  priority?: TaskPriority | "ALL";
  serviceId?: string;
  departmentId?: string;
  mine?: boolean;
  overdue?: boolean;
};

export async function listTasks(ctx: AuthContext, filters: TaskFilters = {}) {
  const where: Prisma.ProductionTaskWhereInput = { institutionId: ctx.institution.id };
  if (filters.status && filters.status !== "ALL") where.status = filters.status;
  if (filters.priority && filters.priority !== "ALL") where.priority = filters.priority;
  if (filters.serviceId) where.serviceId = filters.serviceId;
  if (filters.departmentId) where.departmentId = filters.departmentId;
  if (filters.overdue) {
    where.status = { not: "COMPLETED" };
    where.dueAt = { lt: new Date() };
  }

  if (ctx.membership.role === "VOLUNTEER" || filters.mine) {
    const volunteer = await prisma.volunteerProfile.findFirst({
      where: { institutionId: ctx.institution.id, userId: ctx.user.id },
      select: { id: true },
    });
    const assignments: Prisma.ProductionTaskWhereInput[] = [{ assigneeMembershipId: ctx.membership.id }];
    if (volunteer) assignments.push({ assigneeVolunteerId: volunteer.id });
    if (!filters.mine && ctx.membership.departmentId) {
      assignments.push({ departmentId: ctx.membership.departmentId });
    }
    where.OR = assignments;
  }

  return prisma.productionTask.findMany({
    where,
    include: {
      service: { select: { id: true, title: true, startsAt: true } },
      department: true,
      assigneeMembership: { include: { user: { select: { displayName: true } } } },
      assigneeVolunteer: { select: { id: true, fullName: true } },
    },
    orderBy: [{ status: "asc" }, { priority: "desc" }, { dueAt: "asc" }],
    take: 300,
  });
}

export async function getTaskDetail(ctx: AuthContext, id: string) {
  const task = await prisma.productionTask.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      service: { select: { id: true, title: true, startsAt: true, venue: true } },
      department: true,
      assigneeMembership: { include: { user: { select: { displayName: true, email: true } } } },
      assigneeVolunteer: true,
      createdBy: { select: { displayName: true } },
      notesHistory: {
        include: { author: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!task) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "task", entityId: task.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return { ...task, activity };
}

export async function listAssignableMemberships(ctx: AuthContext) {
  return prisma.membership.findMany({
    where: { institutionId: ctx.institution.id, status: "ACTIVE" },
    include: { user: { select: { displayName: true } }, role: true, department: true },
    orderBy: { user: { displayName: "asc" } },
  });
}

export async function listAssignableVolunteers(ctx: AuthContext) {
  return prisma.volunteerProfile.findMany({
    where: { institutionId: ctx.institution.id, isActive: true },
    select: { id: true, fullName: true, department: { select: { name: true } } },
    orderBy: { fullName: "asc" },
  });
}

async function assertAssigneesInInstitution(
  ctx: AuthContext,
  membershipId?: string | null,
  volunteerId?: string | null,
): Promise<void> {
  if (membershipId) {
    const membership = await prisma.membership.findFirst({
      where: { id: membershipId, institutionId: ctx.institution.id },
      select: { id: true },
    });
    if (!membership) throw new NotFoundError("The selected team member does not belong to this institution.");
  }
  if (volunteerId) {
    const volunteer = await prisma.volunteerProfile.findFirst({
      where: { id: volunteerId, institutionId: ctx.institution.id },
      select: { id: true },
    });
    if (!volunteer) throw new NotFoundError("The selected volunteer does not belong to this institution.");
  }
}

function computeDueAt(input: { dueDate?: string; dueTime?: string }, timeZone: string): Date | null {
  if (!input.dueDate) return null;
  return zonedInputToUtc(`${input.dueDate}T${input.dueTime ?? "09:00"}`, timeZone);
}

export async function createTask(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "task.create");
  const input = parseInput(taskInputSchema, raw);

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  if (
    ctx.membership.role === "DEPARTMENT_LEAD" &&
    service?.departmentId &&
    service.departmentId !== ctx.membership.departmentId
  ) {
    throw new ForbiddenError("You cannot add tasks to a service owned by another department.");
  }

  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, service?.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);
  await assertAssigneesInInstitution(ctx, input.assigneeMembershipId, input.assigneeVolunteerId);

  const dueAt = computeDueAt(input, ctx.institution.timezone);

  return prisma.$transaction(async (tx) => {
    const task = await tx.productionTask.create({
      data: {
        institutionId: ctx.institution.id,
        serviceId: service?.id ?? null,
        departmentId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        priority: input.priority,
        dueAt,
        assigneeMembershipId: input.assigneeMembershipId ?? null,
        assigneeVolunteerId: input.assigneeVolunteerId ?? null,
        createdById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "task.created",
      entityType: "task",
      entityId: task.id,
      summary: `Created task “${task.title}”`,
      metadata: { serviceId: service?.id ?? null, priority: task.priority },
    });
    return task;
  });
}

export async function updateTask(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "task.update");
  const input = parseInput(taskUpdateSchema, raw);
  const existing = await findTask(ctx, input.taskId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, departmentOfTask(existing), {
    resourceLabel: "tasks",
  });

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, service?.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);
  await assertAssigneesInInstitution(ctx, input.assigneeMembershipId, input.assigneeVolunteerId);

  const dueAt = computeDueAt(input, ctx.institution.timezone);
  const completedAt =
    input.status === "COMPLETED" ? existing.completedAt ?? new Date() : null;

  return prisma.$transaction(async (tx) => {
    const task = await tx.productionTask.update({
      where: { id: existing.id },
      data: {
        serviceId: service?.id ?? null,
        departmentId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        priority: input.priority,
        dueAt,
        assigneeMembershipId: input.assigneeMembershipId ?? null,
        assigneeVolunteerId: input.assigneeVolunteerId ?? null,
        completedAt,
      },
    });
    await recordActivity(tx, ctx, {
      action: "task.updated",
      entityType: "task",
      entityId: task.id,
      summary: `Updated task “${task.title}”`,
      metadata: { status: task.status, priority: task.priority },
    });
    return task;
  });
}

export async function updateTaskStatus(ctx: AuthContext, raw: Record<string, unknown>) {
  const input = parseInput(taskStatusSchema, raw);
  const task = await findTask(ctx, input.taskId);

  const canManage = can(ctx.membership.role, "task.update");
  const isOwnTask = task.assigneeMembershipId === ctx.membership.id;
  const canUpdateOwn = can(ctx.membership.role, "task.update_own") && isOwnTask;

  if (!canManage && !canUpdateOwn) {
    throw new ForbiddenError("You can only update progress on tasks assigned to you.");
  }
  if (canManage) {
    assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, departmentOfTask(task), {
      resourceLabel: "tasks",
    });
  }

  if (input.status === "COMPLETED" && task.status === "COMPLETED") {
    throw new ConflictError("This task is already complete.");
  }

  const completedAt = input.status === "COMPLETED" ? new Date() : null;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.productionTask.update({
      where: { id: task.id },
      data: {
        status: input.status,
        completedAt,
        completionNotes: input.completionNotes ?? (input.status === "COMPLETED" ? task.completionNotes : null),
      },
    });
    await recordActivity(tx, ctx, {
      action: input.status === "COMPLETED" ? "task.completed" : "task.status_changed",
      entityType: "task",
      entityId: task.id,
      summary:
        input.status === "COMPLETED"
          ? `Completed task “${task.title}”`
          : `Moved task “${task.title}” to ${input.status.replaceAll("_", " ").toLowerCase()}`,
      metadata: { from: task.status, to: input.status },
    });
    return updated;
  });
}

export async function addTaskNote(ctx: AuthContext, raw: Record<string, unknown>) {
  const input = parseInput(taskNoteSchema, raw);
  const task = await findTask(ctx, input.taskId);

  const isOwnTask = task.assigneeMembershipId === ctx.membership.id;
  const allowed =
    can(ctx.membership.role, "task.update") || (can(ctx.membership.role, "task.update_own") && isOwnTask);
  if (!allowed) throw new ForbiddenError("You cannot comment on this task.");
  if (can(ctx.membership.role, "task.update")) {
    assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, departmentOfTask(task), {
      resourceLabel: "tasks",
    });
  }

  return prisma.$transaction(async (tx) => {
    const note = await tx.taskNote.create({
      data: {
        institutionId: ctx.institution.id,
        taskId: task.id,
        authorId: ctx.user.id,
        body: input.body,
      },
    });
    await recordActivity(tx, ctx, {
      action: "task.note_added",
      entityType: "task",
      entityId: task.id,
      summary: `Added a progress note to “${task.title}”`,
    });
    return note;
  });
}
