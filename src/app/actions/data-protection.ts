"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  completeExportRequest,
  declareRetentionPolicy,
  decideDataSubjectRequest,
  executeErasure,
  openDataSubjectRequest,
} from "@/lib/domain/data-protection";

function revalidateDataProtection() {
  revalidatePath("/data-protection");
  revalidatePath("/settings");
  revalidatePath("/overview");
}

export async function declareRetentionPolicyAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const policy = await declareRetentionPolicy(ctx, formDataToObject(formData));
    revalidateDataProtection();
    return { message: `Declared ${policy.retainDays} days for ${policy.retentionClass}.` };
  });
}

export async function openDataSubjectRequestAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const request = await openDataSubjectRequest(ctx, formDataToObject(formData));
    revalidateDataProtection();
    return { message: `Recorded a ${request.kind.toLowerCase()} request.`, id: request.id };
  });
}

export async function decideDataSubjectRequestAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const request = await decideDataSubjectRequest(ctx, formDataToObject(formData));
    revalidateDataProtection();
    return { message: `Request recorded as ${request.state.toLowerCase()}.`, id: request.id };
  });
}

export async function completeExportRequestAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const requestId = String(formData.get("requestId") ?? "");
    const exported = await completeExportRequest(ctx, requestId);
    revalidateDataProtection();
    return {
      message:
        exported.basis === "IDENTITY_ONLY"
          ? "Export completed: identity and membership only, no activity or volunteer record is held."
          : `Export completed: ${exported.subject.activityAuthored} authored event(s) and ${exported.subject.volunteerProfiles.length} volunteer record(s).`,
      id: requestId,
    };
  });
}

export async function executeErasureAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const requestId = String(formData.get("requestId") ?? "");
    const outcome = await executeErasure(ctx, requestId);
    revalidateDataProtection();
    return {
      message: `Erasure executed: ${outcome.redactedFieldCount} field(s) redacted, ${outcome.membershipsSuspended} membership(s) suspended. The accountability record was preserved.`,
      id: requestId,
    };
  });
}
