import { cache } from "react";
import { redirect } from "next/navigation";
import type { RoleKey } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { readSession } from "./session";

export type AuthContext = {
  user: {
    id: string;
    firebaseUid: string;
    email: string;
    displayName: string;
    activeInstitutionId: string | null;
  };
  membership: {
    id: string;
    role: RoleKey;
    departmentId: string | null;
    title: string | null;
  };
  institution: {
    id: string;
    name: string;
    slug: string;
    location: string;
    country: string;
    currency: string;
    timezone: string;
    departmentName: string;
    isDemo: boolean;
  };
};

export type Viewer = {
  user: {
    id: string;
    firebaseUid: string;
    email: string;
    displayName: string;
    activeInstitutionId: string | null;
  };
  membership: {
    id: string;
    role: RoleKey;
    departmentId: string | null;
    title: string | null;
  } | null;
  institution: AuthContext["institution"] | null;
};

/**
 * Resolves the signed-in user and their active membership.
 * The institution always comes from the persisted membership, never from client input.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const identity = await readSession();
  if (!identity) return null;

  let user = await prisma.user.findUnique({ where: { firebaseUid: identity.uid } });

  if (!user && identity.email) {
    const pending = await prisma.user.findUnique({ where: { email: identity.email } });
    if (pending && pending.firebaseUid.startsWith("pending:")) {
      user = await prisma.user.update({
        where: { id: pending.id },
        data: { firebaseUid: identity.uid, lastSeenAt: new Date() },
      });
    }
  }

  if (!user) return null;

  const memberships = await prisma.membership.findMany({
    where: { userId: user.id, status: "ACTIVE" },
    include: { role: true, department: true, institution: true },
    orderBy: { createdAt: "asc" },
  });

  const membership =
    memberships.find((entry) => entry.institutionId === user!.activeInstitutionId) ?? memberships[0] ?? null;

  return {
    user: {
      id: user.id,
      firebaseUid: user.firebaseUid,
      email: user.email,
      displayName: user.displayName,
      activeInstitutionId: user.activeInstitutionId,
    },
    membership: membership
      ? {
          id: membership.id,
          role: membership.role.key,
          departmentId: membership.departmentId,
          title: membership.title,
        }
      : null,
    institution: membership
      ? {
          id: membership.institution.id,
          name: membership.institution.name,
          slug: membership.institution.slug,
          location: membership.institution.location,
          country: membership.institution.country,
          currency: membership.institution.currency,
          timezone: membership.institution.timezone,
          departmentName: membership.institution.departmentName,
          isDemo: membership.institution.isDemo,
        }
      : null,
  };
});

export async function getAuthContext(): Promise<AuthContext | null> {
  const viewer = await getViewer();
  if (!viewer || !viewer.membership || !viewer.institution) return null;
  return { user: viewer.user, membership: viewer.membership, institution: viewer.institution };
}

export async function requirePageContext(): Promise<AuthContext> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  if (!viewer.membership || !viewer.institution) redirect("/access-pending");
  return { user: viewer.user, membership: viewer.membership, institution: viewer.institution };
}

export async function requireActionContext(): Promise<AuthContext> {
  const viewer = await getViewer();
  if (!viewer) throw new UnauthorizedError();
  if (!viewer.membership || !viewer.institution) {
    throw new ForbiddenError("Your account has no active membership in an institution.");
  }
  return { user: viewer.user, membership: viewer.membership, institution: viewer.institution };
}
