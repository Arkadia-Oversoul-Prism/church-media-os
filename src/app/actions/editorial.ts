"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  cancelEditorialEntry,
  createEditorialEntry,
  publishEditorialEntry,
  scheduleEditorialEntry,
  unscheduleEditorialEntry,
  updateEditorialEntry,
} from "@/lib/domain/editorial";

function revalidateCalendar() {
  revalidatePath("/calendar");
  revalidatePath("/overview");
  revalidatePath("/reports");
}

export async function createEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await createEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” added to the calendar.`, id: entry.id };
  });
}

export async function updateEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await updateEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” updated.`, id: entry.id };
  });
}

export async function scheduleEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await scheduleEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” scheduled.`, id: entry.id };
  });
}

export async function unscheduleEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await unscheduleEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” returned to planning.`, id: entry.id };
  });
}

export async function publishEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await publishEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” marked published.`, id: entry.id };
  });
}

export async function cancelEditorialEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await cancelEditorialEntry(ctx, formDataToObject(formData));
    revalidateCalendar();
    return { message: `“${entry.title}” cancelled.`, id: entry.id };
  });
}
