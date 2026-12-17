export type ActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string[]>;
  id?: string;
  timestamp?: number;
};

export const IDLE_ACTION_STATE: ActionState = { status: "idle" };
