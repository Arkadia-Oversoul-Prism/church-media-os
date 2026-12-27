"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, formFile, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { addMediaVersion, registerMedia, transitionMedia, updateMediaMeta } from "@/lib/domain/media";

function revalidateMedia(id?: string) {
  revalidatePath("/media");
  revalidatePath("/overview");
  revalidatePath("/reports");
  if (id) revalidatePath(`/media/${id}`);
}

export async function registerMediaAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const asset = await registerMedia(ctx, formDataToObject(formData), formFile(formData));
    revalidateMedia(asset.id);
    redirect(`/media/${asset.id}`);
  });
}

export async function addMediaVersionAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const version = await addMediaVersion(ctx, formDataToObject(formData), formFile(formData));
    revalidateMedia(version.mediaAssetId);
    return { message: `Version ${version.versionNumber} stored. The original is preserved.` };
  });
}

export async function transitionMediaAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const asset = await transitionMedia(ctx, formDataToObject(formData));
    revalidateMedia(asset.id);
    return { message: `Media moved to ${asset.lifecycle.toLowerCase()}.` };
  });
}

export async function updateMediaMetaAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const asset = await updateMediaMeta(ctx, formDataToObject(formData));
    revalidateMedia(asset.id);
    return { message: "Media record updated." };
  });
}

export async function transitionMediaFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  const asset = await transitionMedia(ctx, {
    mediaAssetId: String(formData.get("mediaAssetId") ?? ""),
    to: String(formData.get("to") ?? ""),
    rationale: formData.get("rationale") ?? undefined,
  });
  revalidateMedia(asset.id);
}

/**
 * Reviewer decision. Both outcomes travel through `transitionMedia` so there is exactly
 * one code path that can move an asset out of review.
 */
export async function decideMediaReviewAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const decision = String(formData.get("decision") ?? "");
    const asset = await transitionMedia(ctx, {
      mediaAssetId: String(formData.get("mediaAssetId") ?? ""),
      to: decision === "APPROVED" ? "APPROVED" : "ORIGINAL",
      rationale: formData.get("rationale") ?? undefined,
    });
    revalidateMedia(asset.id);
    return { message: decision === "APPROVED" ? "Approval recorded." : "Changes requested." };
  });
}
