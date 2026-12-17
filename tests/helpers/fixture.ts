import { randomUUID } from "node:crypto";
import type { RoleKey } from "@prisma/client";
import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";

const ROLE_NAMES: Record<RoleKey, string> = {
  OWNER: "Owner",
  ADMIN: "Administrator",
  DEPARTMENT_LEAD: "Department Lead",
  VOLUNTEER: "Volunteer",
  VIEWER: "Viewer",
};

export type Fixture = {
  institutionId: string;
  slug: string;
  departments: { media: string; sound: string };
  serviceId: string;
  equipment: { available: string; retired: string; otherDepartment: string };
  memberships: Record<RoleKey, string>;
  ctx: Record<RoleKey, AuthContext>;
};

export async function resetTestData() {
  await prisma.institution.deleteMany({ where: { slug: { startsWith: "test-" } } });
  await prisma.user.deleteMany({ where: { firebaseUid: { startsWith: "test:" } } });
}

export async function createFixture(): Promise<Fixture> {
  const suffix = randomUUID().slice(0, 8);
  const slug = `test-${suffix}`;

  const institution = await prisma.institution.create({
    data: {
      slug,
      name: "Test Chapel",
      location: "Test City",
      country: "Nigeria",
      departmentName: "Media",
      currency: "NGN",
      timezone: "Africa/Lagos",
      settings: { defaultVenue: "Main Hall", defaultServiceDurationMinutes: 90, defaultCallTimeMinutes: 45 },
    },
  });

  const roles = {} as Record<RoleKey, string>;
  for (const key of Object.keys(ROLE_NAMES) as RoleKey[]) {
    const role = await prisma.role.create({
      data: { institutionId: institution.id, key, name: ROLE_NAMES[key] },
    });
    roles[key] = role.id;
  }

  const media = await prisma.department.create({
    data: { institutionId: institution.id, name: "Media", slug: "media" },
  });
  const sound = await prisma.department.create({
    data: { institutionId: institution.id, name: "Sound", slug: "sound" },
  });

  const ctx = {} as Record<RoleKey, AuthContext>;
  const memberships = {} as Record<RoleKey, string>;

  for (const key of Object.keys(ROLE_NAMES) as RoleKey[]) {
    const user = await prisma.user.create({
      data: {
        firebaseUid: `test:${suffix}:${key}`,
        email: `${key.toLowerCase()}@${slug}.test`,
        displayName: `${ROLE_NAMES[key]} ${suffix}`,
        activeInstitutionId: institution.id,
      },
    });
    const membership = await prisma.membership.create({
      data: {
        institutionId: institution.id,
        userId: user.id,
        roleId: roles[key],
        departmentId: key === "DEPARTMENT_LEAD" || key === "VOLUNTEER" ? media.id : null,
        status: "ACTIVE",
      },
    });
    memberships[key] = membership.id;
    ctx[key] = {
      user: {
        id: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        displayName: user.displayName,
        activeInstitutionId: institution.id,
      },
      membership: {
        id: membership.id,
        role: key,
        departmentId: membership.departmentId,
        title: null,
      },
      institution: {
        id: institution.id,
        name: institution.name,
        slug: institution.slug,
        location: institution.location,
        country: institution.country,
        currency: institution.currency,
        timezone: institution.timezone,
        departmentName: institution.departmentName,
        isDemo: institution.isDemo,
      },
    };
  }

  const service = await prisma.service.create({
    data: {
      institutionId: institution.id,
      departmentId: media.id,
      title: "Test Sunday Service",
      startsAt: new Date(Date.now() + 3 * 86_400_000),
      venue: "Main Hall",
      status: "PLANNED",
      createdById: ctx.OWNER.user.id,
    },
  });

  const available = await prisma.equipment.create({
    data: {
      institutionId: institution.id,
      assetTag: "T-CAM-1",
      name: "Test camera",
      category: "Camera",
      condition: "GOOD",
      departmentId: media.id,
    },
  });
  const retired = await prisma.equipment.create({
    data: {
      institutionId: institution.id,
      assetTag: "T-CAM-2",
      name: "Retired camera",
      category: "Camera",
      condition: "RETIRED",
      departmentId: media.id,
    },
  });
  const otherDepartment = await prisma.equipment.create({
    data: {
      institutionId: institution.id,
      assetTag: "T-AUD-1",
      name: "Sound console",
      category: "Audio",
      condition: "GOOD",
      departmentId: sound.id,
    },
  });

  return {
    institutionId: institution.id,
    slug,
    departments: { media: media.id, sound: sound.id },
    serviceId: service.id,
    equipment: { available: available.id, retired: retired.id, otherDepartment: otherDepartment.id },
    memberships,
    ctx,
  };
}

export async function activityCount(institutionId: string, action?: string) {
  return prisma.activityEvent.count({
    where: { institutionId, ...(action ? { action } : {}) },
  });
}
