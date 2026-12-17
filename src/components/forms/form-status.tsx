"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ActionState } from "@/lib/action-state";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

const FormStateContext = createContext<ActionState>(IDLE_ACTION_STATE);

export function FormStateProvider({ state, children }: { state: ActionState; children: ReactNode }) {
  return <FormStateContext.Provider value={state}>{children}</FormStateContext.Provider>;
}

export function useFormStateValue(): ActionState {
  return useContext(FormStateContext);
}

export function FieldError({ name }: { name: string }) {
  const state = useContext(FormStateContext);
  const errors = state.status === "error" ? state.fieldErrors?.[name] : undefined;
  if (!errors || errors.length === 0) return null;
  return <p className="text-xs font-medium text-critical">{errors[0]}</p>;
}
