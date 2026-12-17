"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, formFile, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { createArchiveRecord } from "@/lib/domain/archive";

export async function createArchiveAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await createArchiveRecord(ctx, formDataToObject(formData), formFile(formData));
    revalidatePath("/archive");
    revalidatePath("/overview");
    revalidatePath("/reports");
    redirect(`/archive/${record.id}`);
  });
}
