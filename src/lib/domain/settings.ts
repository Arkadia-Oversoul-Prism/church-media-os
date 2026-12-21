import { Prisma, type RoleKey } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission, can, isManager } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { slugify } from "@/lib/format";
import {
  departmentInputSchema,
  departmentUpdateSchema,
  institutionSchema,
  membershipInviteSchema,
  membershipUpdateSchema,
  parseInput,
  preferencesSchema,
  profileSchema,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findMembership } from "./guards";

export type InstitutionPreferences = {
  defaultVenue: string;
  defaultServiceDurationMinutes: number;
  defaultCallTimeMinutes: number;
  requireMediaApproval: boolean;
};

const DEFAULT_PREFERENCES: InstitutionPreferences = {
  defaultVenue: "",
  defaultServiceDurationMinutes: 120,
  defaultCallTimeMinutes: 60,
  requireMediaApproval: true,
};

export function readPreferences(settings: Prisma.JsonValue): InstitutionPreferences {
  const value = (settings ?? {}) as Record<string, unknown>;
  return {
    defaultVenue: typeof value.defaultVenue === "string" ? value.defaultVenue : DEFAULT_PREFERENCES.defaultVenue,
    defaultServiceDurationMinutes:
      typeof value.defaultServiceDurationMinutes === "number"
        ? value.defaultServiceDurationMinutes
        : DEFAULT_PREFERENCES.defaultServiceDurationMinutes,
    defaultCallTimeMinutes:
      typeof value.defaultCallTimeMinutes === "number"
        ? value.defaultCallTimeMinutes
        : DEFAULT_PREFERENCES.defaultCallTimeMinutes,
    requireMediaApproval:
      typeof value.requireMediaApproval === "boolean"
        ? value.requireMediaApproval
        : DEFAULT_PREFERENCES.requireMediaApproval,
  };
}

export const DEFAULT_PREFERENCES_VALUE = DEFAULT_PREFERENCES;

export async function getSettings(ctx: AuthContext) {
  const canManageMembers = can(ctx.membership.role, "membership.manage");

  const [institution, departments, roles, memberships] = await Promise.all([
    prisma.institution.findUnique({ where: { id: ctx.institution.id } }),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id },
      include: { _count: { select: { memberships: true, volunteers: true, services: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.role.findMany({ where: { institutionId: ctx.institution.id }, orderBy: { key: "asc" } }),
    canManageMembers
      ? prisma.membership.findMany({
          where: { institutionId: ctx.institution.id },
          include: { user: true, role: true, department: true },
          orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        })
      : Promise.resolve(null),
  ]);

  if (!institution) throw new NotFoundError("Institution not found.");

  return {
    institution,
    preferences: readPreferences(institution.settings),
    departments,
    roles,
    memberships,
  };
}

export async function updateProfile(ctx: AuthContext, raw: Record<string, unknown>) {
  const input = parseInput(profileSchema, raw);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: ctx.user.id },
      data: { displayName: input.displayName },
    });
    await recordActivity(tx, ctx, {
      action: "profile.updated",
      entityType: "user",
      entityId: user.id,
      summary: "Updated their display name",
    });
    return user;
  });
}

export async function updateInstitution(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "institution.update");
  const input = parseInput(institutionSchema, raw);

  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.update({
      where: { id: ctx.institution.id },
      data: {
        name: input.name,
        location: input.location,
        country: input.country,
        departmentName: input.departmentName,
        currency: input.currency,
        timezone: input.timezone,
      },
    });
    await recordActivity(tx, ctx, {
      action: "institution.updated",
      entityType: "institution",
      entityId: institution.id,
      summary: "Updated institution profile",
    });
    return institution;
  });
}

export async function updatePreferences(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "institution.update");
  const input = parseInput(preferencesSchema, raw);

  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.update({
      where: { id: ctx.institution.id },
      data: { settings: input as unknown as Prisma.InputJsonValue },
    });
    await recordActivity(tx, ctx, {
      action: "institution.preferences_updated",
      entityType: "institution",
      entityId: institution.id,
      summary: "Updated operational preferences",
    });
    return institution;
  });
}

export async function createDepartment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "department.manage");
  const input = parseInput(departmentInputSchema, raw);
  const slug = slugify(input.name);
  if (!slug) throw new ConflictError("Choose a department name with letters or numbers.");

  try {
    return await prisma.$transaction(async (tx) => {
      const department = await tx.department.create({
        data: {
          institutionId: ctx.institution.id,
          name: input.name,
          slug,
          description: input.description ?? null,
        },
      });
      await recordActivity(tx, ctx, {
        action: "department.created",
        entityType: "department",
        entityId: department.id,
        summary: `Created department “${department.name}”`,
      });
      return department;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("A department with that name already exists.");
    }
    throw error;
  }
}

export async function updateDepartment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "department.manage");
  const input = parseInput(departmentUpdateSchema, raw);
  await assertDepartmentExists(ctx, input.departmentId);

  return prisma.$transaction(async (tx) => {
    const department = await tx.department.update({
      where: { id: input.departmentId },
      data: { name: input.name, description: input.description ?? null, isActive: input.isActive },
    });
    await recordActivity(tx, ctx, {
      action: "department.updated",
      entityType: "department",
      entityId: department.id,
      summary: `Updated department “${department.name}”`,
      metadata: { isActive: department.isActive },
    });
    return department;
  });
}

export async function inviteMember(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "membership.manage");
  const input = parseInput(membershipInviteSchema, raw);

  const role = await prisma.role.findFirst({
    where: { institutionId: ctx.institution.id, key: input.roleKey },
  });
  if (!role) throw new NotFoundError("Role not found in this institution.");
  if (input.departmentId) await assertDepartmentExists(ctx, input.departmentId);

  const existingUser = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingUser) {
    const existingMembership = await prisma.membership.findFirst({
      where: { institutionId: ctx.institution.id, userId: existingUser.id },
    });
    if (existingMembership) throw new ConflictError("That person already has a membership in this institution.");
  }

  return prisma.$transaction(async (tx) => {
    const user =
      existingUser ??
      (await tx.user.create({
        data: {
          firebaseUid: `pending:${input.email}`,
          email: input.email,
          displayName: input.displayName ?? input.email.split("@")[0],
        },
      }));

    const membership = await tx.membership.create({
      data: {
        institutionId: ctx.institution.id,
        userId: user.id,
        roleId: role.id,
        departmentId: input.departmentId ?? null,
        status: "ACTIVE",
        title: input.title ?? null,
      },
    });

    await recordActivity(tx, ctx, {
      action: "membership.created",
      entityType: "membership",
      entityId: membership.id,
      summary: `Added ${user.displayName} as ${role.name}`,
      metadata: { email: user.email, role: role.key },
    });

    return membership;
  });
}

export async function updateMembership(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "membership.manage");
  const input = parseInput(membershipUpdateSchema, raw);
  const membership = await findMembership(ctx, input.membershipId);

  if (membership.userId === ctx.user.id && (input.status !== "ACTIVE" || input.roleKey !== membership.role.key)) {
    throw new ForbiddenError("You cannot change your own role or suspend your own membership.");
  }

  const role = await prisma.role.findFirst({
    where: { institutionId: ctx.institution.id, key: input.roleKey },
  });
  if (!role) throw new NotFoundError("Role not found in this institution.");
  if (input.departmentId) await assertDepartmentExists(ctx, input.departmentId);

  const owners = await prisma.membership.count({
    where: { institutionId: ctx.institution.id, status: "ACTIVE", role: { key: "OWNER" } },
  });
  if (
    membership.role.key === "OWNER" &&
    owners <= 1 &&
    (input.roleKey !== "OWNER" || input.status !== "ACTIVE")
  ) {
    throw new ConflictError("An institution must keep at least one active owner.");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.membership.update({
      where: { id: membership.id },
      data: {
        roleId: role.id,
        departmentId: input.departmentId ?? null,
        status: input.status,
        title: input.title ?? null,
      },
    });
    await recordActivity(tx, ctx, {
      action: "membership.updated",
      entityType: "membership",
      entityId: updated.id,
      summary: `Updated ${membership.user.displayName}: ${role.name}${input.status === "ACTIVE" ? "" : ` (${input.status.toLowerCase()})`}`,
      metadata: { role: input.roleKey, status: input.status },
    });
    return updated;
  });
}

export async function setActiveInstitution(ctx: AuthContext, institutionId: string) {
  const membership = await prisma.membership.findFirst({
    where: { institutionId, userId: ctx.user.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (!membership) throw new ForbiddenError("You do not have an active membership in that institution.");

  await prisma.user.update({ where: { id: ctx.user.id }, data: { activeInstitutionId: institutionId } });
}

export async function listUserInstitutions(ctx: AuthContext) {
  return prisma.membership.findMany({
    where: { userId: ctx.user.id, status: "ACTIVE" },
    include: { institution: { select: { id: true, name: true, slug: true } }, role: true },
    orderBy: { createdAt: "asc" },
  });
}

export function roleLabel(role: RoleKey): string {
  switch (role) {
    case "OWNER":
      return "Owner";
    case "ADMIN":
      return "Administrator";
    case "DEPARTMENT_LEAD":
      return "Department Lead";
    case "VOLUNTEER":
      return "Volunteer";
    case "VIEWER":
      return "Viewer";
  }
}

export function canManageMembers(role: RoleKey): boolean {
  return isManager(role);
}
