"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { abandonRun, handOffToReview, recordStage, startRun } from "@/lib/domain/post-production";

function revalidatePostProduction(runId?: string | null) {
  revalidatePath("/post-production");
  revalidatePath("/media");
  revalidatePath("/overview");
  if (runId) revalidatePath(`/post-production/${runId}`);
}

export async function startRunAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const run = await startRun(ctx, formDataToObject(formData));
    revalidatePostProduction(run.id);
    redirect(`/post-production/${run.id}`);
  });
}

export async function recordStageAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await recordStage(ctx, formDataToObject(formData));
    revalidatePostProduction(record.runId);
    return { message: `${record.stage.replaceAll("_", " ").toLowerCase()} recorded.`, id: record.runId };
  });
}

export async function abandonRunAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const run = await abandonRun(ctx, formDataToObject(formData));
    revalidatePostProduction(run.id);
    return { message: "Run abandoned. The stage records stay readable.", id: run.id };
  });
}

export async function handOffToReviewAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const result = await handOffToReview(ctx, formDataToObject(formData));
    revalidatePostProduction(String(formData.get("runId") ?? ""));
    return {
      message: `Handed to review at version ${result.versionNumber}.`,
      id: result.mediaAssetId,
    };
  });
}
