"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  addDeliverable,
  createProject,
  transitionDeliverable,
  transitionProject,
  updateProject,
  writeBrief,
} from "@/lib/domain/projects";

function revalidateProjects(projectId?: string | null) {
  revalidatePath("/projects");
  revalidatePath("/overview");
  revalidatePath("/reports");
  if (projectId) revalidatePath(`/projects/${projectId}`);
}

export async function createProjectAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const project = await createProject(ctx, formDataToObject(formData));
    revalidateProjects(project.id);
    redirect(`/projects/${project.id}`);
  });
}

export async function updateProjectAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const project = await updateProject(ctx, formDataToObject(formData));
    revalidateProjects(project.id);
    return { message: "Project details updated.", id: project.id };
  });
}

export async function writeBriefAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const brief = await writeBrief(ctx, formDataToObject(formData));
    revalidateProjects(brief.projectId);
    return { message: `Brief revision ${brief.version} recorded.`, id: brief.projectId };
  });
}

export async function addDeliverableAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const deliverable = await addDeliverable(ctx, formDataToObject(formData));
    revalidateProjects(deliverable.projectId);
    return { message: "Deliverable added.", id: deliverable.projectId };
  });
}

export async function transitionProjectAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const project = await transitionProject(ctx, formDataToObject(formData));
    revalidateProjects(project.id);
    return { message: `Project is now ${project.status.toLowerCase().replaceAll("_", " ")}.`, id: project.id };
  });
}

export async function transitionDeliverableAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const deliverable = await transitionDeliverable(ctx, formDataToObject(formData));
    revalidateProjects(deliverable.projectId);
    return { message: `Deliverable is now ${deliverable.state.toLowerCase()}.`, id: deliverable.projectId };
  });
}
