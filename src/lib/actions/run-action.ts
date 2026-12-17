import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";

export async function runAction(
  fn: () => Promise<{ message?: string; id?: string } | void>,
): Promise<ActionState> {
  try {
    const result = await fn();
    return {
      status: "success",
      message: result?.message,
      id: result?.id,
      timestamp: Date.now(),
    };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: error.fieldErrors,
        timestamp: Date.now(),
      };
    }
    console.error("[action] unexpected error", error);
    return {
      status: "error",
      message: "Something went wrong while saving. Please try again.",
      timestamp: Date.now(),
    };
  }
}

export function formDataToObject(formData: FormData): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") result[key] = value;
  }
  return result;
}

export function formFile(formData: FormData, key = "file"): File | null {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}
