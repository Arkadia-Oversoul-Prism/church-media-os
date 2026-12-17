"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  addMaintenance,
  checkoutEquipment,
  createEquipment,
  reportIncident,
  resolveIncident,
  returnEquipment,
  updateEquipment,
} from "@/lib/domain/equipment";

function revalidateEquipment(id?: string) {
  revalidatePath("/equipment");
  revalidatePath("/overview");
  revalidatePath("/reports");
  if (id) revalidatePath(`/equipment/${id}`);
}

export async function createEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const equipment = await createEquipment(ctx, formDataToObject(formData));
    revalidateEquipment(equipment.id);
    redirect(`/equipment/${equipment.id}`);
  });
}

export async function updateEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const equipment = await updateEquipment(ctx, formDataToObject(formData));
    revalidateEquipment(equipment.id);
    return { message: "Equipment record updated.", id: equipment.id };
  });
}

export async function checkoutEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const custody = await checkoutEquipment(ctx, formDataToObject(formData));
    revalidateEquipment(custody.equipmentId);
    return { message: "Equipment checked out and custody recorded.", id: custody.id };
  });
}

export async function returnEquipmentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const custody = await returnEquipment(ctx, formDataToObject(formData));
    revalidateEquipment(custody.equipmentId);
    return { message: "Equipment returned. Custody history preserved.", id: custody.id };
  });
}

export async function addMaintenanceAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const record = await addMaintenance(ctx, formDataToObject(formData));
    revalidateEquipment(record.equipmentId);
    return { message: "Maintenance record added." };
  });
}

export async function reportIncidentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const incident = await reportIncident(ctx, formDataToObject(formData));
    revalidatePath("/overview");
    revalidatePath("/equipment");
    revalidatePath("/reports");
    revalidatePath("/services");
    if (incident.equipmentId) revalidatePath(`/equipment/${incident.equipmentId}`);
    if (incident.serviceId) revalidatePath(`/services/${incident.serviceId}`);
    return { message: "Incident recorded.", id: incident.id };
  });
}

export async function resolveIncidentAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const incident = await resolveIncident(ctx, formDataToObject(formData));
    revalidatePath("/overview");
    revalidatePath("/equipment");
    revalidatePath("/reports");
    if (incident.equipmentId) revalidatePath(`/equipment/${incident.equipmentId}`);
    if (incident.serviceId) revalidatePath(`/services/${incident.serviceId}`);
    return { message: "Incident updated.", id: incident.id };
  });
}

export async function resolveIncidentFormAction(formData: FormData): Promise<void> {
  const ctx = await requireActionContext();
  const incident = await resolveIncident(ctx, {
    incidentId: String(formData.get("incidentId") ?? ""),
    status: String(formData.get("status") ?? "RESOLVED"),
    resolutionNotes: String(formData.get("resolutionNotes") ?? ""),
  });
  revalidatePath("/equipment");
  revalidatePath("/overview");
  if (incident.equipmentId) revalidatePath(`/equipment/${incident.equipmentId}`);
  if (incident.serviceId) revalidatePath(`/services/${incident.serviceId}`);
}
