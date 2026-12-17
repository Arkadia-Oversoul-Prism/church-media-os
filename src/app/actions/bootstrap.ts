"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { bootstrapInstitution } from "@/lib/domain/bootstrap";

export async function bootstrapAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const institution = await bootstrapInstitution(formDataToObject(formData));
    redirect(`/overview?institution=${institution.slug}`);
  });
}
