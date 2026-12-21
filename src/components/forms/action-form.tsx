"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { IDLE_ACTION_STATE, type ActionState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { FormStateProvider } from "./form-status";

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  variant?: "primary" | "brass" | "secondary" | "danger";
  size?: "sm" | "md";
  className?: string;
  footer?: ReactNode;
  successMessage?: string;
  resetOnSuccess?: boolean;
  compact?: boolean;
};

export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Saving…",
  variant = "primary",
  size = "md",
  className = "",
  footer,
  successMessage,
  resetOnSuccess = false,
  compact = false,
}: Props) {
  const [state, formAction, pending] = useActionState(action, IDLE_ACTION_STATE);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "success" && resetOnSuccess) {
      formRef.current?.reset();
    }
  }, [state, resetOnSuccess]);

  return (
    <FormStateProvider state={state}>
      <form ref={formRef} action={formAction} className={className}>
        <div className={compact ? "space-y-3" : "space-y-4"}>{children}</div>
        {state.status === "error" && state.message ? (
          <div className="mt-3">
            <Alert tone="error">{state.message}</Alert>
          </div>
        ) : null}
        {state.status === "success" ? (
          <div className="mt-3">
            <Alert tone="success">{state.message ?? successMessage ?? "Saved."}</Alert>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="submit" variant={variant} size={size} disabled={pending}>
            {pending ? pendingLabel : submitLabel}
          </Button>
          {footer}
        </div>
      </form>
    </FormStateProvider>
  );
}
