"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { AppError } from "@/lib/errors";
import {
  createDestination,
  recordDistribution,
  setDestinationStatus,
  withdrawDistribution,
} from "@/lib/domain/distribution";
import { dispatchDistribution } from "@/lib/domain/distribution-dispatch";

function revalidateDistribution() {
  revalidatePath("/distribution");
  revalidatePath("/overview");
  revalidatePath("/reports");
}

/**
 * The form offers one picker for "asset and version" because a version is only
 * meaningful inside its asset; this splits the single value back into the two ids
 * the domain contract requires.
 */
function splitVersionBinding(raw: Record<string, unknown>): Record<string, unknown> {
  const binding = typeof raw.versionBinding === "string" ? raw.versionBinding : "";
  const [mediaAssetId, mediaVersionId, ...rest] = binding.split(":");
  if (!mediaAssetId || !mediaVersionId || rest.length > 0) {
    throw new AppError("Choose the media version that was delivered.", {
      status: 422,
      code: "VALIDATION",
      fieldErrors: { versionBinding: ["Choose the media version that was delivered."] },
    });
  }
  const remaining = { ...raw };
  delete remaining.versionBinding;
  return { ...remaining, mediaAssetId, mediaVersionId };
}

export async function createDestinationAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const destination = await createDestination(ctx, formDataToObject(formData));
    revalidateDistribution();
    return { message: `“${destination.name}” added as a ${destination.channel.toLowerCase()} destination.`, id: destination.id };
  });
}

export async function setDestinationStatusAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const destination = await setDestinationStatus(ctx, formDataToObject(formData));
    revalidateDistribution();
    return {
      message:
        destination.status === "ACTIVE"
          ? `“${destination.name}” re-enabled.`
          : `“${destination.name}” disabled; no new delivery can be recorded against it.`,
      id: destination.id,
    };
  });
}

export async function recordDistributionAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await recordDistribution(ctx, splitVersionBinding(formDataToObject(formData)));
    revalidateDistribution();
    return { message: "Delivery recorded.", id: record.id };
  });
}

export async function dispatchDistributionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await dispatchDistribution(ctx, splitVersionBinding(formDataToObject(formData)));
    revalidateDistribution();
    return { message: "Dispatch accepted by the destination.", id: record.id };
  });
}

export async function withdrawDistributionAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await withdrawDistribution(ctx, formDataToObject(formData));
    revalidateDistribution();
    return { message: "Delivery withdrawn and the reason recorded.", id: record.id };
  });
}
