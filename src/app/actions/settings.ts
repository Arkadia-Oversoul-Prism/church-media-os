"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  createDepartment,
  inviteMember,
  setActiveInstitution,
  updateDepartment,
  updateInstitution,
  updateMembership,
  updatePreferences,
  updateProfile,
} from "@/lib/domain/settings";

export async function updateProfileAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updateProfile(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return { message: "Display name updated." };
  });
}

export async function updateInstitutionAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updateInstitution(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return { message: "Institution profile updated." };
  });
}

export async function updatePreferencesAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updatePreferences(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    return { message: "Operational preferences saved." };
  });
}

export async function createDepartmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await createDepartment(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    return { message: "Department created." };
  });
}

export async function updateDepartmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updateDepartment(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    return { message: "Department updated." };
  });
}

export async function inviteMemberAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await inviteMember(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    return { message: "Membership created." };
  });
}

export async function updateMembershipAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updateMembership(ctx, formDataToObject(formData));
    revalidatePath("/settings");
    return { message: "Membership updated." };
  });
}

export async function switchInstitutionAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await setActiveInstitution(ctx, String(formData.get("institutionId") ?? ""));
    revalidatePath("/", "layout");
    redirect("/overview");
  });
}
