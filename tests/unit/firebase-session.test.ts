import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, { value: string; options?: Record<string, unknown> }>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => cookieJar.get(name),
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      cookieJar.set(name, { value, options });
    },
    delete: (name: string) => cookieJar.delete(name),
  }),
}));

import { readSession, SESSION_COOKIE, setFirebaseSession, clearSession } from "@/lib/auth/session";

describe("Firebase application sessions", () => {
  beforeEach(() => {
    cookieJar.clear();
    process.env.AUTH_SECRET = "test-only-session-secret-that-is-long-enough";
  });

  it("persists a verified identity in an HttpOnly, same-site cookie", async () => {
    await setFirebaseSession({ uid: "uid-alpha", email: "ALPHA@example.com" });
    const cookie = cookieJar.get(SESSION_COOKIE);
    expect(cookie?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 });
    await expect(readSession()).resolves.toEqual({
      uid: "uid-alpha",
      email: "alpha@example.com",
      provider: "firebase",
    });
  });

  it("keeps identities isolated between separate user sessions", async () => {
    await setFirebaseSession({ uid: "uid-alpha" });
    const alphaCookie = cookieJar.get(SESSION_COOKIE)!.value;

    await setFirebaseSession({ uid: "uid-beta" });
    await expect(readSession()).resolves.toMatchObject({ uid: "uid-beta" });

    cookieJar.set(SESSION_COOKIE, { value: alphaCookie });
    await expect(readSession()).resolves.toMatchObject({ uid: "uid-alpha" });
  });

  // Tampering must change the *signed* data. Flipping the last base64url character of a
  // 32-byte HMAC only touches its two unused bits, so the decoded signature can be
  // byte-identical and the tampered cookie is legitimately accepted — that made the old
  // assertion fail roughly one run in twenty. Tamper with the payload and with a signature
  // byte that is always significant instead.
  it("rejects a modified cookie", async () => {
    await setFirebaseSession({ uid: "uid-alpha" });
    const cookie = cookieJar.get(SESSION_COOKIE)!.value;
    const [payload, signature] = cookie.split(".");

    const flipped = (value: string) => `${value[0] === "a" ? "b" : "a"}${value.slice(1)}`;
    const tamperedPayload = `${flipped(payload)}.${signature}`;
    const tamperedSignature = `${payload}.${flipped(signature)}`;

    cookieJar.set(SESSION_COOKIE, { value: tamperedPayload });
    await expect(readSession()).resolves.toBeNull();

    cookieJar.set(SESSION_COOKIE, { value: tamperedSignature });
    await expect(readSession()).resolves.toBeNull();

    cookieJar.set(SESSION_COOKIE, { value: `${payload}.${signature}.extra` });
    await expect(readSession()).resolves.toBeNull();
  });

  it("clears the application session on sign-out", async () => {
    await setFirebaseSession({ uid: "uid-alpha" });
    await clearSession();
    await expect(readSession()).resolves.toBeNull();
  });
});
