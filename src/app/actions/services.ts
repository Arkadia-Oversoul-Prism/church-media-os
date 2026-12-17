"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { addServiceNote, createService, updateService } from "@/lib/domain/services";

function revalidateService(id?: string) {
  revalidatePath("/services");
  revalidatePath("/overview");
  revalidatePath("/production");
  revalidatePath("/reports");
  if (id) revalidatePath(`/services/${id}`);
}

export async function createServiceAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const service = await createService(ctx, formDataToObject(formData));
    revalidateService(service.id);
    redirect(`/services/${service.id}`);
  });
}

export async function updateServiceAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const service = await updateService(ctx, formDataToObject(formData));
    revalidateService(service.id);
    redirect(`/services/${service.id}`);
  });
}

export async function addServiceNoteAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await addServiceNote(ctx, formDataToObject(formData));
    revalidateService(String(formData.get("serviceId") ?? ""));
    return { message: "Note recorded." };
  });
}
