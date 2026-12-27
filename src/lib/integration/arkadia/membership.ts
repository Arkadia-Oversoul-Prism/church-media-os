import { prisma } from "@/lib/db";
import type { ProductMembership } from "./discovery";

/**
 * Product-side authorization for the Arkadia integration surface (CONTRACT-02 §8.4).
 *
 * The platform answers "which Arkadia workspaces may this subject see". It never
 * answers "may this person use Church Media OS": that remains product-owned and is
 * resolved here, from the product's own membership table, before any platform call.
 */
export async function findActiveProductMembership(firebaseUid: string): Promise<ProductMembership | null> {
  if (!firebaseUid) return null;

  const user = await prisma.user.findUnique({
    where: { firebaseUid },
    select: {
      id: true,
      activeInstitutionId: true,
      memberships: {
        where: { status: "ACTIVE" },
        select: {
          id: true,
          institutionId: true,
          role: { select: { key: true } },
          institution: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!user || user.memberships.length === 0) return null;

  const membership =
    user.memberships.find((entry) => entry.institutionId === user.activeInstitutionId) ??
    user.memberships[0];

  return {
    membership_id: membership.id,
    role: membership.role.key,
    institution_id: membership.institutionId,
    institution_name: membership.institution.name,
  };
}
