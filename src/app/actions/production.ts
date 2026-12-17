"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import { addTaskNote, createTask, updateTask, updateTaskStatus } from "@/lib/domain/tasks";

function revalidateTasks(serviceId?: string | null) {
  revalidatePath("/production");
  revalidatePath("/overview");
  revalidatePath("/reports");
  if (serviceId) revalidatePath(`/services/${serviceId}`);
}

export async function createTaskAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const task = await createTask(ctx, formDataToObject(formData));
    revalidateTasks(task.serviceId);
    redirect(`/production/${task.id}`);
  });
}

export async function updateTaskAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const task = await updateTask(ctx, formDataToObject(formData));
    revalidateTasks(task.serviceId);
    redirect(`/production/${task.id}`);
  });
}

export async function updateTaskStatusAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const task = await updateTaskStatus(ctx, formDataToObject(formData));
    revalidateTasks(task.serviceId);
    revalidatePath(`/production/${task.id}`);
    return { message: "Task status updated.", id: task.id };
  });
}

export async function addTaskNoteAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await addTaskNote(ctx, formDataToObject(formData));
    revalidatePath("/production");
    revalidatePath(`/production/${String(formData.get("taskId") ?? "")}`);
    return { message: "Progress note added." };
  });
}

export async function completeTaskFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  const task = await updateTaskStatus(ctx, {
    taskId: String(formData.get("taskId") ?? ""),
    status: "COMPLETED",
  });
  revalidateTasks(task.serviceId);
  revalidatePath(`/production/${task.id}`);
}
