"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { formDataToObject, runAction } from "@/lib/actions/run-action";
import { requireActionContext } from "@/lib/auth/context";
import {
  addBudgetLine,
  changeBudgetState,
  createBudget,
  recordCostEntry,
  voidCostEntry,
} from "@/lib/domain/finance";

function revalidateFinance() {
  revalidatePath("/finance");
  revalidatePath("/reports");
  revalidatePath("/overview");
}

export async function createBudgetAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const budget = await createBudget(ctx, formDataToObject(formData));
    revalidateFinance();
    return { message: `“${budget.name}” created as a draft budget.`, id: budget.id };
  });
}

export async function changeBudgetStateAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const budget = await changeBudgetState(ctx, formDataToObject(formData));
    revalidateFinance();
    return { message: `“${budget.name}” is now ${budget.state.toLowerCase()}.`, id: budget.id };
  });
}

export async function addBudgetLineAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const line = await addBudgetLine(ctx, formDataToObject(formData));
    revalidateFinance();
    return { message: `Planned “${line.description}”.`, id: line.id };
  });
}

export async function recordCostEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await recordCostEntry(ctx, formDataToObject(formData));
    revalidateFinance();
    return { message: "Cost recorded.", id: entry.id };
  });
}

export async function voidCostEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const ctx = await requireActionContext();
    const entry = await voidCostEntry(ctx, formDataToObject(formData));
    revalidateFinance();
    return { message: "Cost entry voided and kept for audit.", id: entry.id };
  });
}
