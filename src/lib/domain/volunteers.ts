import { Prisma, type Availability } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, can } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import {
  assignmentSchema,
  assignmentStatusSchema,
  parseInput,
  skillSchema,
  trainingSchema,
  volunteerInputSchema,
  volunteerUpdateSchema,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findService, findVolunteer, resolveDepartmentForWrite } from "./guards";

export type VolunteerFilters = {
  q?: string;
  departmentId?: string;
  active?: "active" | "inactive" | "all";
  availability?: Availability | "ALL";
};

export async function listVolunteers(ctx: AuthContext, filters: VolunteerFilters = {}) {
  const where: Prisma.VolunteerProfileWhereInput = { institutionId: ctx.institution.id };
  if (filters.departmentId) where.departmentId = filters.departmentId;
  if (filters.active === "active") where.isActive = true;
  if (filters.active === "inactive") where.isActive = false;
  if (filters.availability && filters.availability !== "ALL") where.availability = filters.availability;
  if (filters.q) {
    where.OR = [
      { fullName: { contains: filters.q, mode: "insensitive" } },
      { email: { contains: filters.q, mode: "insensitive" } },
      { phone: { contains: filters.q, mode: "insensitive" } },
    ];
  }

  return prisma.volunteerProfile.findMany({
    where,
    include: {
      department: true,
      skills: { orderBy: { name: "asc" } },
      _count: { select: { assignments: true, training: true } },
    },
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    take: 300,
  });
}

export async function getVolunteerDetail(ctx: AuthContext, id: string) {
  const volunteer = await prisma.volunteerProfile.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      department: true,
      user: { select: { id: true, email: true, displayName: true } },
      skills: { orderBy: { name: "asc" } },
      training: { orderBy: [{ status: "asc" }, { createdAt: "desc" }] },
      assignments: {
        include: {
          service: { select: { id: true, title: true, startsAt: true, status: true, venue: true } },
        },
        orderBy: { service: { startsAt: "desc" } },
        take: 50,
      },
    },
  });
  if (!volunteer) return null;

  const activity = await prisma.activityEvent.findMany({
    where: {
      institutionId: ctx.institution.id,
      OR: [
        { entityType: "volunteer", entityId: volunteer.id },
        { entityType: "service", entityId: { in: volunteer.assignments.map((assignment) => assignment.serviceId) } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  return { ...volunteer, activity };
}

export async function createVolunteer(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "volunteer.create");
  const input = parseInput(volunteerInputSchema, raw);
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  return prisma.$transaction(async (tx) => {
    const volunteer = await tx.volunteerProfile.create({
      data: {
        institutionId: ctx.institution.id,
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? null,
        departmentId,
        experienceLevel: input.experienceLevel,
        availability: input.availability,
        isActive: input.isActive,
        joinedAt: input.joinedDate ? zonedInputToUtc(`${input.joinedDate}T00:00`) : new Date(),
        mentorshipNotes: input.mentorshipNotes ?? null,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "volunteer.created",
      entityType: "volunteer",
      entityId: volunteer.id,
      summary: `Added volunteer “${volunteer.fullName}”`,
      metadata: { experienceLevel: volunteer.experienceLevel },
    });
    return volunteer;
  });
}

export async function updateVolunteer(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "volunteer.update");
  const input = parseInput(volunteerUpdateSchema, raw);
  const existing = await findVolunteer(ctx, input.volunteerId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "volunteers",
  });

  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, existing.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  return prisma.$transaction(async (tx) => {
    const volunteer = await tx.volunteerProfile.update({
      where: { id: existing.id },
      data: {
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? null,
        departmentId,
        experienceLevel: input.experienceLevel,
        availability: input.availability,
        isActive: input.isActive,
        joinedAt: input.joinedDate ? zonedInputToUtc(`${input.joinedDate}T00:00`) : existing.joinedAt,
        mentorshipNotes: input.mentorshipNotes ?? null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "volunteer.updated",
      entityType: "volunteer",
      entityId: volunteer.id,
      summary: `Updated volunteer “${volunteer.fullName}”`,
    });
    return volunteer;
  });
}

export async function addSkill(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "volunteer.update");
  const input = parseInput(skillSchema, raw);
  const volunteer = await findVolunteer(ctx, input.volunteerId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, volunteer.departmentId, {
    resourceLabel: "volunteers",
  });

  try {
    return await prisma.$transaction(async (tx) => {
      const skill = await tx.volunteerSkill.create({
        data: {
          institutionId: ctx.institution.id,
          volunteerId: volunteer.id,
          name: input.name,
          level: input.level,
        },
      });
      await recordActivity(tx, ctx, {
        action: "volunteer.skill_added",
        entityType: "volunteer",
        entityId: volunteer.id,
        summary: `Recorded skill “${skill.name}” for ${volunteer.fullName}`,
      });
      return skill;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("That skill is already recorded for this volunteer.");
    }
    throw error;
  }
}

export async function removeSkill(ctx: AuthContext, volunteerId: string, skillId: string) {
  assertPermission(ctx.membership.role, "volunteer.update");
  const volunteer = await findVolunteer(ctx, volunteerId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, volunteer.departmentId, {
    resourceLabel: "volunteers",
  });

  const skill = await prisma.volunteerSkill.findFirst({
    where: { id: skillId, volunteerId, institutionId: ctx.institution.id },
  });
  if (!skill) throw new NotFoundError("Skill not found.");

  return prisma.$transaction(async (tx) => {
    await tx.volunteerSkill.delete({ where: { id: skill.id } });
    await recordActivity(tx, ctx, {
      action: "volunteer.skill_removed",
      entityType: "volunteer",
      entityId: volunteer.id,
      summary: `Removed skill “${skill.name}” from ${volunteer.fullName}`,
    });
  });
}

export async function addTraining(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "volunteer.update");
  const input = parseInput(trainingSchema, raw);
  const volunteer = await findVolunteer(ctx, input.volunteerId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, volunteer.departmentId, {
    resourceLabel: "volunteers",
  });

  return prisma.$transaction(async (tx) => {
    const record = await tx.trainingRecord.create({
      data: {
        institutionId: ctx.institution.id,
        volunteerId: volunteer.id,
        title: input.title,
        provider: input.provider ?? null,
        status: input.status,
        completedAt:
          input.status === "COMPLETED"
            ? input.completedDate
              ? zonedInputToUtc(`${input.completedDate}T12:00`)
              : new Date()
            : null,
        notes: input.notes ?? null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "volunteer.training_recorded",
      entityType: "volunteer",
      entityId: volunteer.id,
      summary: `Recorded training “${record.title}” for ${volunteer.fullName}`,
      metadata: { status: record.status },
    });
    return record;
  });
}

export async function assignVolunteer(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "assignment.manage");
  const input = parseInput(assignmentSchema, raw);
  const service = await findService(ctx, input.serviceId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, service.departmentId, {
    resourceLabel: "service assignments",
  });
  const volunteer = await findVolunteer(ctx, input.volunteerId);

  try {
    return await prisma.$transaction(async (tx) => {
      const assignment = await tx.serviceAssignment.create({
        data: {
          institutionId: ctx.institution.id,
          serviceId: service.id,
          volunteerId: volunteer.id,
          position: input.position,
          callTime: input.callTime ? zonedInputToUtc(input.callTime, ctx.institution.timezone) : null,
          notes: input.notes ?? null,
        },
      });
      await recordActivity(tx, ctx, {
        action: "service.volunteer_assigned",
        entityType: "service",
        entityId: service.id,
        summary: `Assigned ${volunteer.fullName} as ${assignment.position} for “${service.title}”`,
        metadata: { assignmentId: assignment.id, volunteerId: volunteer.id },
      });
      return assignment;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("That volunteer is already assigned to this position for the service.");
    }
    throw error;
  }
}

export async function updateAssignmentStatus(ctx: AuthContext, raw: Record<string, unknown>) {
  const input = parseInput(assignmentStatusSchema, raw);
  const assignment = await prisma.serviceAssignment.findFirst({
    where: { id: input.assignmentId, institutionId: ctx.institution.id },
    include: { service: true, volunteer: true },
  });
  if (!assignment) throw new NotFoundError("Assignment not found.");

  const isSelf = assignment.volunteer.userId === ctx.user.id;
  const canManage = can(ctx.membership.role, "assignment.manage");

  if (!canManage && !isSelf) throw new ForbiddenError("You can only respond to your own assignments.");
  if (canManage) {
    assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, assignment.service.departmentId, {
      resourceLabel: "service assignments",
    });
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.serviceAssignment.update({
      where: { id: assignment.id },
      data: { status: input.status },
    });
    await recordActivity(tx, ctx, {
      action: "service.assignment_updated",
      entityType: "service",
      entityId: assignment.serviceId,
      summary: `Marked ${assignment.volunteer.fullName} as ${input.status.toLowerCase()} for “${assignment.service.title}”`,
      metadata: { assignmentId: assignment.id, status: input.status },
    });
    return updated;
  });
}

export async function removeAssignment(ctx: AuthContext, assignmentId: string) {
  assertPermission(ctx.membership.role, "assignment.manage");
  const assignment = await prisma.serviceAssignment.findFirst({
    where: { id: assignmentId, institutionId: ctx.institution.id },
    include: { service: true, volunteer: true },
  });
  if (!assignment) throw new NotFoundError("Assignment not found.");
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, assignment.service.departmentId, {
    resourceLabel: "service assignments",
  });

  return prisma.$transaction(async (tx) => {
    await tx.serviceAssignment.delete({ where: { id: assignment.id } });
    await recordActivity(tx, ctx, {
      action: "service.volunteer_unassigned",
      entityType: "service",
      entityId: assignment.serviceId,
      summary: `Removed ${assignment.volunteer.fullName} from “${assignment.service.title}”`,
    });
  });
}

export async function allocateEquipmentToService(
  ctx: AuthContext,
  raw: { serviceId: string; equipmentId: string; note?: string },
) {
  assertPermission(ctx.membership.role, "equipment.update");
  const service = await findService(ctx, raw.serviceId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, service.departmentId, {
    resourceLabel: "service equipment",
  });
  const equipment = await prisma.equipment.findFirst({
    where: { id: raw.equipmentId, institutionId: ctx.institution.id },
  });
  if (!equipment) throw new NotFoundError("Equipment not found.");

  try {
    return await prisma.$transaction(async (tx) => {
      const allocation = await tx.serviceEquipment.create({
        data: {
          institutionId: ctx.institution.id,
          serviceId: service.id,
          equipmentId: equipment.id,
          note: raw.note?.trim() || null,
        },
      });
      await recordActivity(tx, ctx, {
        action: "service.equipment_allocated",
        entityType: "service",
        entityId: service.id,
        summary: `Allocated “${equipment.name}” to “${service.title}”`,
        metadata: { equipmentId: equipment.id },
      });
      return allocation;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("That equipment is already allocated to this service.");
    }
    throw error;
  }
}

export async function releaseEquipmentFromService(ctx: AuthContext, allocationId: string) {
  assertPermission(ctx.membership.role, "equipment.update");
  const allocation = await prisma.serviceEquipment.findFirst({
    where: { id: allocationId, institutionId: ctx.institution.id },
    include: { service: true, equipment: true },
  });
  if (!allocation) throw new NotFoundError("Allocation not found.");
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, allocation.service.departmentId, {
    resourceLabel: "service equipment",
  });

  return prisma.$transaction(async (tx) => {
    await tx.serviceEquipment.delete({ where: { id: allocation.id } });
    await recordActivity(tx, ctx, {
      action: "service.equipment_released",
      entityType: "service",
      entityId: allocation.serviceId,
      summary: `Released “${allocation.equipment.name}” from “${allocation.service.title}”`,
    });
  });
}
