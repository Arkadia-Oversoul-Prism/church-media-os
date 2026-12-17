import { createHmac, timingSafeEqual } from "node:crypto";
import { env, isProduction } from "@/lib/env";
import { ServiceUnavailableError } from "@/lib/errors";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function authSecret(): string {
  const secret = env.authSecret();
  if (secret.length < 32) {
    throw new ServiceUnavailableError(
      "AUTH_SECRET is not configured. Set a random string of at least 32 characters before enabling demo sign-in.",
    );
  }
  return secret;
}

/**
 * Demo sign-in is opt-in. In production it additionally requires a DEMO_ACCESS_CODE
 * of at least 8 characters, so a deployment can never expose an open demo administrator.
 */
export function demoAuthEnabled(): boolean {
  if (!env.demoModeRequested()) return false;
  if (isProduction()) return env.demoAccessCode().trim().length >= 8;
  return true;
}

export function demoAccessCodeRequired(): boolean {
  return isProduction() || env.demoAccessCode().trim().length > 0;
}

export function demoAccessCodeMatches(candidate: string): boolean {
  const expected = env.demoAccessCode().trim();
  if (!expected) return !isProduction();
  const a = Buffer.from(createHmac("sha256", "demo-access-code").update(candidate).digest());
  const b = Buffer.from(createHmac("sha256", "demo-access-code").update(expected).digest());
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signDemoSession(uid: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Date.now() + SESSION_TTL_MS, nonce: Math.random().toString(36).slice(2) }),
  ).toString("base64url");
  const signature = createHmac("sha256", authSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyDemoSession(value: string): { uid: string } | null {
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", authSecret()).update(payload).digest("base64url");
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.uid !== "string" || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Date.now()) return null;
    return { uid: parsed.uid };
  } catch {
    return null;
  }
}
