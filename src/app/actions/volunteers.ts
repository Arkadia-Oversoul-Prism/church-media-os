"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  addSkill,
  addTraining,
  allocateEquipmentToService,
  assignVolunteer,
  createVolunteer,
  releaseEquipmentFromService,
  removeAssignment,
  removeSkill,
  updateAssignmentStatus,
  updateVolunteer,
} from "@/lib/domain/volunteers";

function revalidateVolunteer(id?: string) {
  revalidatePath("/volunteers");
  revalidatePath("/overview");
  revalidatePath("/reports");
  if (id) revalidatePath(`/volunteers/${id}`);
}

export async function createVolunteerAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const volunteer = await createVolunteer(ctx, formDataToObject(formData));
    revalidateVolunteer(volunteer.id);
    redirect(`/volunteers/${volunteer.id}`);
  });
}

export async function updateVolunteerAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const volunteer = await updateVolunteer(ctx, formDataToObject(formData));
    revalidateVolunteer(volunteer.id);
    return { message: "Volunteer profile updated.", id: volunteer.id };
  });
}

export async function addSkillAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await addSkill(ctx, formDataToObject(formData));
    revalidateVolunteer(String(formData.get("volunteerId") ?? ""));
    return { message: "Skill recorded." };
  });
}

export async function removeSkillAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await removeSkill(ctx, String(formData.get("volunteerId") ?? ""), String(formData.get("skillId") ?? ""));
    revalidateVolunteer(String(formData.get("volunteerId") ?? ""));
    return { message: "Skill removed." };
  });
}

export async function addTrainingAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await addTraining(ctx, formDataToObject(formData));
    revalidateVolunteer(String(formData.get("volunteerId") ?? ""));
    return { message: "Training record added." };
  });
}

export async function assignVolunteerAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await assignVolunteer(ctx, formDataToObject(formData));
    const serviceId = String(formData.get("serviceId") ?? "");
    revalidatePath(`/services/${serviceId}`);
    revalidatePath("/volunteers");
    revalidatePath("/overview");
    return { message: "Volunteer assigned." };
  });
}

export async function updateAssignmentStatusAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await updateAssignmentStatus(ctx, formDataToObject(formData));
    revalidatePath("/volunteers");
    revalidatePath("/services");
    revalidatePath("/overview");
    const serviceId = String(formData.get("serviceId") ?? "");
    if (serviceId) revalidatePath(`/services/${serviceId}`);
    return { message: "Assignment updated." };
  });
}

export async function removeAssignmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await removeAssignment(ctx, String(formData.get("assignmentId") ?? ""));
    revalidatePath("/volunteers");
    const serviceId = String(formData.get("serviceId") ?? "");
    if (serviceId) revalidatePath(`/services/${serviceId}`);
    return { message: "Assignment removed." };
  });
}

export async function allocateEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await allocateEquipmentToService(ctx, {
      serviceId: String(formData.get("serviceId") ?? ""),
      equipmentId: String(formData.get("equipmentId") ?? ""),
      note: String(formData.get("note") ?? ""),
    });
    revalidatePath(`/services/${String(formData.get("serviceId") ?? "")}`);
    revalidatePath("/equipment");
    return { message: "Equipment allocated to service." };
  });
}

export async function releaseEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    await releaseEquipmentFromService(ctx, String(formData.get("allocationId") ?? ""));
    revalidatePath(`/services/${String(formData.get("serviceId") ?? "")}`);
    revalidatePath("/equipment");
    return { message: "Equipment released from service." };
  });
}

export async function removeAssignmentFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  await removeAssignment(ctx, String(formData.get("assignmentId") ?? ""));
  revalidatePath("/volunteers");
  const serviceId = String(formData.get("serviceId") ?? "");
  if (serviceId) revalidatePath(`/services/${serviceId}`);
}

export async function releaseEquipmentFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  await releaseEquipmentFromService(ctx, String(formData.get("allocationId") ?? ""));
  revalidatePath(`/services/${String(formData.get("serviceId") ?? "")}`);
  revalidatePath("/equipment");
}

export async function updateAssignmentStatusFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  await updateAssignmentStatus(ctx, {
    assignmentId: String(formData.get("assignmentId") ?? ""),
    status: String(formData.get("status") ?? "ASSIGNED"),
  });
  revalidatePath("/volunteers");
  revalidatePath("/services");
  const serviceId = String(formData.get("serviceId") ?? "");
  if (serviceId) revalidatePath(`/services/${serviceId}`);
  revalidatePath(`/volunteers/${String(formData.get("volunteerId") ?? "")}`);
}

export async function removeSkillFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  await removeSkill(ctx, String(formData.get("volunteerId") ?? ""), String(formData.get("skillId") ?? ""));
  revalidatePath(`/volunteers/${String(formData.get("volunteerId") ?? "")}`);
}
