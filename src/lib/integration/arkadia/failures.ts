/**
 * Failure vocabulary for the Arkadia integration boundary.
 *
 * Contract §6 requires the five interesting states to stay distinguishable
 * internally even when an external 404 deliberately conceals existence, and
 * §8.7 forbids translating unavailable or forbidden into empty success. Every
 * platform interaction therefore returns either verified data or one of these
 * codes — there is no third outcome.
 */

export type ArkadiaFailureCode =
  | "PLATFORM_NOT_CONFIGURED"
  | "PLATFORM_UNAUTHORIZED"
  | "PLATFORM_FORBIDDEN"
  | "PLATFORM_NOT_FOUND"
  | "PLATFORM_CONFLICT"
  | "PLATFORM_INVALID"
  | "PLATFORM_REJECTED"
  | "PLATFORM_RATE_LIMITED"
  | "PLATFORM_UNAVAILABLE"
  | "PLATFORM_INCOMPATIBLE_VERSION"
  | "PLATFORM_MALFORMED_RESPONSE"
  | "PLATFORM_TIMEOUT"
  | "PLATFORM_UNREACHABLE";

export type ArkadiaFailure = {
  ok: false;
  code: ArkadiaFailureCode;
  /** HTTP status observed at the platform boundary, or null if no response arrived. */
  status: number | null;
  /** Machine code from the platform error envelope, when one was returned. */
  platform_code: string | null;
  /** Correlator echoed by the platform, when present. */
  request_id: string | null;
};

export type ArkadiaSuccess<T> = {
  ok: true;
  data: T;
  request_id: string | null;
};

export type ArkadiaResult<T> = ArkadiaSuccess<T> | ArkadiaFailure;

export function platformFailure(
  code: ArkadiaFailureCode,
  options: { status?: number | null; platformCode?: string | null; requestId?: string | null } = {},
): ArkadiaFailure {
  return {
    ok: false,
    code,
    status: options.status ?? null,
    platform_code: options.platformCode ?? null,
    request_id: options.requestId ?? null,
  };
}

/** HTTP status a product surface should return for a platform failure. */
export const ARKADIA_FAILURE_HTTP_STATUS: Record<ArkadiaFailureCode, number> = {
  PLATFORM_NOT_CONFIGURED: 503,
  PLATFORM_UNAUTHORIZED: 401,
  PLATFORM_FORBIDDEN: 403,
  PLATFORM_NOT_FOUND: 404,
  PLATFORM_CONFLICT: 409,
  PLATFORM_INVALID: 422,
  PLATFORM_REJECTED: 502,
  PLATFORM_RATE_LIMITED: 429,
  PLATFORM_UNAVAILABLE: 503,
  PLATFORM_INCOMPATIBLE_VERSION: 502,
  PLATFORM_MALFORMED_RESPONSE: 502,
  PLATFORM_TIMEOUT: 504,
  PLATFORM_UNREACHABLE: 503,
};
