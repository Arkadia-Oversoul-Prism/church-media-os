import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env, isProduction } from "@/lib/env";
import { demoAuthEnabled, signDemoSession, verifyDemoSession } from "./demo";

export const SESSION_COOKIE = "cmo_session";
const FIREBASE_PREFIX = "fb.";
const DEMO_PREFIX = "demo.";
const FIREBASE_SESSION_SECONDS = 8 * 60 * 60;
const DEMO_SESSION_SECONDS = 8 * 60 * 60;

export type SessionIdentity = {
  uid: string;
  email?: string;
  provider: "firebase" | "demo";
};

type SignedFirebaseSession = {
  uid: string;
  email?: string;
  exp: number;
};

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction(),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

function sessionSecret(): string {
  const secret = env.authSecret();
  if (secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters.");
  return secret;
}

function signFirebaseSession(identity: Pick<SessionIdentity, "uid" | "email">): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: identity.uid,
      ...(identity.email ? { email: identity.email.toLowerCase() } : {}),
      exp: Math.floor(Date.now() / 1000) + FIREBASE_SESSION_SECONDS,
    } satisfies SignedFirebaseSession),
  ).toString("base64url");
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyFirebaseSession(value: string): SessionIdentity | null {
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra) return null;

  try {
    const expected = createHmac("sha256", sessionSecret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<SignedFirebaseSession>;
    if (typeof parsed.uid !== "string" || parsed.uid.length < 1 || parsed.uid.length > 128) return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return {
      uid: parsed.uid,
      email: typeof parsed.email === "string" ? parsed.email : undefined,
      provider: "firebase",
    };
  } catch {
    return null;
  }
}

export async function readSession(): Promise<SessionIdentity | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) {
    console.info("[auth-session] request_cookie_missing");
    return null;
  }

  if (raw.startsWith(DEMO_PREFIX)) {
    if (!demoAuthEnabled()) return null;
    const identity = verifyDemoSession(raw.slice(DEMO_PREFIX.length));
    return identity ? { uid: identity.uid, provider: "demo" } : null;
  }

  if (raw.startsWith(FIREBASE_PREFIX)) {
    const identity = verifyFirebaseSession(raw.slice(FIREBASE_PREFIX.length));
    console.info("[auth-session] firebase_cookie_verification", { valid: Boolean(identity) });
    return identity;
  }

  return null;
}

/** Build the short-lived HttpOnly cookie after Firebase ID-token verification. */
export function createFirebaseSessionCookie(identity: Pick<SessionIdentity, "uid" | "email">) {
  return {
    name: SESSION_COOKIE,
    value: `${FIREBASE_PREFIX}${signFirebaseSession(identity)}`,
    options: cookieOptions(FIREBASE_SESSION_SECONDS),
  };
}

/** Store a short-lived, HttpOnly application session when a response object is unavailable. */
export async function setFirebaseSession(identity: Pick<SessionIdentity, "uid" | "email">): Promise<void> {
  const store = await cookies();
  const cookie = createFirebaseSessionCookie(identity);
  store.set(cookie.name, cookie.value, cookie.options);
}

export async function setDemoSession(uid: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, `${DEMO_PREFIX}${signDemoSession(uid)}`, cookieOptions(DEMO_SESSION_SECONDS));
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
