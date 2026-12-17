import type { Prisma } from "@prisma/client";
import type { AuthContext } from "@/lib/auth/context";

export type ActivityInput = {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Prisma.InputJsonValue;
};

/** Writes an accountability record. Call only inside a successful transaction. */
export async function recordActivity(
  tx: Prisma.TransactionClient,
  ctx: AuthContext,
  input: ActivityInput,
): Promise<void> {
  await tx.activityEvent.create({
    data: {
      institutionId: ctx.institution.id,
      actorId: ctx.user.id,
      actorName: ctx.user.displayName,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      metadata: input.metadata,
    },
  });
}
