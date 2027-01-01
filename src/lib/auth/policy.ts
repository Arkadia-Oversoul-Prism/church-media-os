import type { RoleKey } from "@prisma/client";
import { ForbiddenError } from "@/lib/errors";

export const PERMISSIONS = [
  "institution.read",
  "institution.update",
  "department.manage",
  "membership.manage",
  "service.read",
  "service.create",
  "service.update",
  "task.read",
  "task.create",
  "task.update",
  "task.update_own",
  "project.read",
  "project.create",
  "project.manage",
  "equipment.read",
  "equipment.create",
  "equipment.update",
  "equipment.checkout",
  "equipment.return",
  "equipment.maintain",
  "incident.read",
  "incident.create",
  "incident.resolve",
  "volunteer.read",
  "volunteer.create",
  "volunteer.update",
  "assignment.manage",
  "media.read",
  "media.create",
  "media.review",
  "media.approve",
  "media.publish",
  "media.archive",
  "post_production.read",
  "post_production.manage",
  "post_production.signoff",
  "distribution.read",
  "distribution.manage",
  "archive.read",
  "archive.create",
  "report.read",
  "calendar.read",
  "calendar.manage",
  "calendar.publish",
  "activity.read",
  "overview.read",
  "finance.read",
  "finance.manage",
  "data.protection.read",
  "data.protection.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL_PERMISSIONS = [...PERMISSIONS];

const DEPARTMENT_LEAD_PERMISSIONS: Permission[] = [
  "institution.read",
  "service.read",
  "service.create",
  "service.update",
  "task.read",
  "task.create",
  "task.update",
  "project.read",
  "project.create",
  "project.manage",
  "equipment.read",
  "equipment.create",
  "equipment.update",
  "equipment.checkout",
  "equipment.return",
  "equipment.maintain",
  "incident.read",
  "incident.create",
  "incident.resolve",
  "volunteer.read",
  "volunteer.create",
  "volunteer.update",
  "assignment.manage",
  "media.read",
  "media.create",
  "media.review",
  "media.approve",
  "media.publish",
  "media.archive",
  "post_production.read",
  "post_production.manage",
  "post_production.signoff",
  "archive.read",
  "archive.create",
  "report.read",
  "finance.read",
  "finance.manage",
  "calendar.read",
  "calendar.manage",
  "calendar.publish",
  "distribution.read",
  "activity.read",
  "overview.read",
];

const VOLUNTEER_PERMISSIONS: Permission[] = [
  "institution.read",
  "service.read",
  "task.read",
  "task.update_own",
  "project.read",
  "equipment.read",
  "incident.read",
  "incident.create",
  "volunteer.read",
  "media.read",
  "media.create",
  "media.review",
  "post_production.read",
  "post_production.manage",
  "archive.read",
  "calendar.read",
  "distribution.read",
  "overview.read",
];

const VIEWER_PERMISSIONS: Permission[] = [
  "institution.read",
  "service.read",
  "task.read",
  "project.read",
  "equipment.read",
  "incident.read",
  "volunteer.read",
  "media.read",
  "post_production.read",
  "archive.read",
  "report.read",
  "calendar.read",
  "distribution.read",
  "overview.read",
];

export const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  OWNER: ALL_PERMISSIONS,
  ADMIN: ALL_PERMISSIONS,
  DEPARTMENT_LEAD: DEPARTMENT_LEAD_PERMISSIONS,
  VOLUNTEER: VOLUNTEER_PERMISSIONS,
  VIEWER: VIEWER_PERMISSIONS,
};

export function can(role: RoleKey, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function assertPermission(role: RoleKey, permission: Permission): void {
  if (!can(role, permission)) {
    throw new ForbiddenError(`Your role (${role.replaceAll("_", " ").toLowerCase()}) cannot perform this action.`);
  }
}

export function isManager(role: RoleKey): boolean {
  return role === "OWNER" || role === "ADMIN";
}

/**
 * Department leads are confined to the department on their membership.
 * Resources without a department belong to managers only.
 */
export function isWithinDepartmentScope(
  role: RoleKey,
  memberDepartmentId: string | null,
  resourceDepartmentId: string | null | undefined,
): boolean {
  if (isManager(role)) return true;
  if (role !== "DEPARTMENT_LEAD") return false;
  if (!memberDepartmentId) return false;
  return Boolean(resourceDepartmentId) && memberDepartmentId === resourceDepartmentId;
}

export function assertDepartmentScope(
  role: RoleKey,
  memberDepartmentId: string | null,
  resourceDepartmentId: string | null | undefined,
  options: { resourceLabel?: string } = {},
): void {
  if (!isWithinDepartmentScope(role, memberDepartmentId, resourceDepartmentId)) {
    const label = options.resourceLabel ?? "this record";
    throw new ForbiddenError(`You can only manage ${label} within your own department.`);
  }
}

/** Contact details are restricted to managers, department leads and the volunteer themselves. */
export function canViewContactDetails(role: RoleKey, isSelf: boolean): boolean {
  if (isSelf) return true;
  return role === "OWNER" || role === "ADMIN" || role === "DEPARTMENT_LEAD";
}
