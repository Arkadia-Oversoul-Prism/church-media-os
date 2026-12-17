import { createHmac, timingSafeEqual } from "node:crypto";
import type { RoleKey } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { readSession } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { ConflictError, ForbiddenError, ServiceUnavailableError, UnauthorizedError } from "@/lib/errors";
import { slugify } from "@/lib/format";
import { bootstrapSchema, parseInput } from "@/lib/validation/schemas";
import { DEFAULT_PREFERENCES_VALUE } from "./settings";

export const ROLE_DEFINITIONS: Array<{ key: RoleKey; name: string; description: string }> = [
  { key: "OWNER", name: "Owner", description: "Full institutional control, including membership and settings." },
  { key: "ADMIN", name: "Administrator", description: "Operational and membership administration." },
  { key: "DEPARTMENT_LEAD", name: "Department Lead", description: "Manages operations inside an assigned department." },
  { key: "VOLUNTEER", name: "Volunteer", description: "Views assignments and updates progress on their own tasks." },
  { key: "VIEWER", name: "Viewer", description: "Read-only access to permitted institutional records." },
];

function secretMatches(candidate: string, expected: string): boolean {
  const a = createHmac("sha256", "institution-setup").update(candidate).digest();
  const b = createHmac("sha256", "institution-setup").update(expected).digest();
  return a.length === b.length && timingSafeEqual(a, b);
}

export function bootstrapConfigured(): boolean {
  return env.setupSecret().length >= 16;
}

/**
 * One-time institutional bootstrap. Requires an authenticated user, an explicit
 * server-side setup secret, and a slug that has not been used before.
 */
export async function bootstrapInstitution(raw: Record<string, unknown>) {
  const expectedSecret = env.setupSecret();
  if (expectedSecret.length < 16) {
    throw new ServiceUnavailableError(
      "Institution bootstrap is disabled. Set INSTITUTION_SETUP_SECRET to at least 16 characters on the server.",
    );
  }

  const input = parseInput(bootstrapSchema, raw);
  if (!secretMatches(input.setupSecret, expectedSecret)) {
    throw new ForbiddenError("The institution setup secret is incorrect.");
  }

  const identity = await readSession();
  if (!identity) throw new UnauthorizedError("Sign in before bootstrapping an institution.");

  const existing = await prisma.institution.findUnique({ where: { slug: input.slug }, select: { id: true } });
  if (existing) {
    throw new ConflictError("An institution with that slug has already been set up. Bootstrap runs once per institution.");
  }

  const email = identity.email ?? `${identity.uid}@demo.churchmediaos.local`;
  const displayName = email.split("@")[0].replace(/[._-]+/g, " ");

  const institution = await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { firebaseUid: identity.uid },
      create: { firebaseUid: identity.uid, email, displayName },
      update: {},
    });

    const created = await tx.institution.create({
      data: {
        slug: input.slug,
        name: input.name,
        location: input.location,
        country: input.country,
        departmentName: input.departmentName,
        currency: input.currency,
        timezone: input.timezone,
        setupCompleteAt: new Date(),
        settings: DEFAULT_PREFERENCES_VALUE,
      },
    });

    await tx.role.createMany({
      data: ROLE_DEFINITIONS.map((role) => ({
        institutionId: created.id,
        key: role.key,
        name: role.name,
        description: role.description,
        isSystem: true,
      })),
    });

    const ownerRole = await tx.role.findFirstOrThrow({
      where: { institutionId: created.id, key: "OWNER" },
    });

    const department = await tx.department.create({
      data: {
        institutionId: created.id,
        name: input.departmentName,
        slug: slugify(input.departmentName) || "media",
        description: `The ${input.departmentName} department.`,
      },
    });

    const membership = await tx.membership.create({
      data: {
        institutionId: created.id,
        userId: user.id,
        roleId: ownerRole.id,
        departmentId: null,
        status: "ACTIVE",
        title: "Institution Owner",
      },
    });

    await tx.user.update({ where: { id: user.id }, data: { activeInstitutionId: created.id } });

    const ctx: AuthContext = {
      user: {
        id: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        displayName: user.displayName,
        activeInstitutionId: created.id,
      },
      membership: { id: membership.id, role: "OWNER", departmentId: null, title: "Institution Owner" },
      institution: {
        id: created.id,
        name: created.name,
        slug: created.slug,
        location: created.location,
        country: created.country,
        currency: created.currency,
        timezone: created.timezone,
        departmentName: created.departmentName,
        isDemo: created.isDemo,
      },
    };

    await recordActivity(tx, ctx, {
      action: "institution.bootstrapped",
      entityType: "institution",
      entityId: created.id,
      summary: `Bootstrapped institution “${created.name}”`,
      metadata: { department: department.name, slug: created.slug },
    });

    return created;
  });

  return institution;
}
