import { cookies } from "next/headers";
import { isProduction } from "@/lib/env";
import { demoAuthEnabled, signDemoSession, verifyDemoSession } from "./demo";
import { firebaseAdminConfigured, getFirebaseAuth } from "./firebase-admin";

export const SESSION_COOKIE = "cmo_session";
const FIREBASE_PREFIX = "fb.";
const DEMO_PREFIX = "demo.";
const FIREBASE_SESSION_MS = 5 * 24 * 60 * 60 * 1000;
const DEMO_SESSION_MS = 8 * 60 * 60 * 1000;

export type SessionIdentity = {
  uid: string;
  email?: string;
  provider: "firebase" | "demo";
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

export async function readSession(): Promise<SessionIdentity | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;

  if (raw.startsWith(DEMO_PREFIX)) {
    if (!demoAuthEnabled()) return null;
    const identity = verifyDemoSession(raw.slice(DEMO_PREFIX.length));
    return identity ? { uid: identity.uid, provider: "demo" } : null;
  }

  if (raw.startsWith(FIREBASE_PREFIX)) {
    if (!firebaseAdminConfigured()) return null;
    try {
      const decoded = await getFirebaseAuth().verifySessionCookie(raw.slice(FIREBASE_PREFIX.length), true);
      return { uid: decoded.uid, email: decoded.email?.toLowerCase(), provider: "firebase" };
    } catch {
      return null;
    }
  }

  return null;
}

export async function setFirebaseSession(idToken: string): Promise<void> {
  const sessionCookie = await getFirebaseAuth().createSessionCookie(idToken, {
    expiresIn: FIREBASE_SESSION_MS,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, `${FIREBASE_PREFIX}${sessionCookie}`, cookieOptions(FIREBASE_SESSION_MS / 1000));
}

export async function setDemoSession(uid: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, `${DEMO_PREFIX}${signDemoSession(uid)}`, cookieOptions(DEMO_SESSION_MS / 1000));
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
