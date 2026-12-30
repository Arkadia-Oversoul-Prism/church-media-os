import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/context";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

export async function findService(ctx: AuthContext, id: string) {
  const service = await prisma.service.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!service) throw new NotFoundError("Service not found.");
  return service;
}

export async function findTask(ctx: AuthContext, id: string) {
  const task = await prisma.productionTask.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: { service: true },
  });
  if (!task) throw new NotFoundError("Task not found.");
  return task;
}

export async function findProject(ctx: AuthContext, id: string) {
  const project = await prisma.project.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!project) throw new NotFoundError("Project not found.");
  return project;
}

export async function findDeliverable(ctx: AuthContext, id: string) {
  const deliverable = await prisma.projectDeliverable.findFirst({
    where: { id, institutionId: ctx.institution.id },
  });
  if (!deliverable) throw new NotFoundError("Deliverable not found.");
  return deliverable;
}

export async function findEquipment(ctx: AuthContext, id: string) {
  const equipment = await prisma.equipment.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!equipment) throw new NotFoundError("Equipment not found.");
  return equipment;
}

export async function findVolunteer(ctx: AuthContext, id: string) {
  const volunteer = await prisma.volunteerProfile.findFirst({
    where: { id, institutionId: ctx.institution.id },
  });
  if (!volunteer) throw new NotFoundError("Volunteer not found.");
  return volunteer;
}

export async function findEditorialEntry(ctx: AuthContext, id: string) {
  const entry = await prisma.editorialEntry.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: { mediaAsset: { select: { id: true, title: true, lifecycle: true } } },
  });
  if (!entry) throw new NotFoundError("Calendar entry not found.");
  return entry;
}

export async function findPostProductionRun(ctx: AuthContext, id: string) {
  const run = await prisma.postProductionRun.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!run) throw new NotFoundError("Post-production run not found.");
  return run;
}

export async function findMediaAsset(ctx: AuthContext, id: string) {
  const asset = await prisma.mediaAsset.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!asset) throw new NotFoundError("Media asset not found.");
  return asset;
}

export async function findArchiveRecord(ctx: AuthContext, id: string) {
  const record = await prisma.archiveRecord.findFirst({ where: { id, institutionId: ctx.institution.id } });
  if (!record) throw new NotFoundError("Archive record not found.");
  return record;
}

export async function findDistributionDestination(ctx: AuthContext, id: string) {
  const destination = await prisma.distributionDestination.findFirst({
    where: { id, institutionId: ctx.institution.id },
  });
  if (!destination) throw new NotFoundError("Distribution destination not found.");
  return destination;
}

export async function findMembership(ctx: AuthContext, id: string) {
  const membership = await prisma.membership.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: { user: true, role: true },
  });
  if (!membership) throw new NotFoundError("Membership not found.");
  return membership;
}

export async function assertDepartmentExists(ctx: AuthContext, departmentId: string): Promise<void> {
  const department = await prisma.department.findFirst({
    where: { id: departmentId, institutionId: ctx.institution.id },
    select: { id: true },
  });
  if (!department) throw new NotFoundError("Department not found in this institution.");
}

/**
 * Department leads can only write inside their own department. Managers may
 * choose any department in the institution.
 */
export function resolveDepartmentForWrite(
  ctx: AuthContext,
  requestedDepartmentId: string | null | undefined,
  fallbackDepartmentId?: string | null,
): string | null {
  if (ctx.membership.role === "DEPARTMENT_LEAD") {
    if (!ctx.membership.departmentId) {
      throw new ForbiddenError("Your membership is not linked to a department, so you cannot manage department records.");
    }
    if (requestedDepartmentId && requestedDepartmentId !== ctx.membership.departmentId) {
      throw new ForbiddenError("You can only manage records within your own department.");
    }
    return ctx.membership.departmentId;
  }
  return requestedDepartmentId ?? fallbackDepartmentId ?? null;
}

export function departmentOfTask(task: {
  departmentId: string | null;
  service?: { departmentId: string | null } | null;
}): string | null {
  return task.departmentId ?? task.service?.departmentId ?? null;
}

export function todayInZone(timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return new Date(`${get("year")}-${get("month")}-${get("day")}T00:00:00.000Z`);
}
