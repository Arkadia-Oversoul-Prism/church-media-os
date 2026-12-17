import { generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";

const projectId = "church-media-os";
const now = 1_800_000_000;

function tokenFor(
  privateKey: KeyObject,
  kid: string,
  overrides: Record<string, unknown> = {},
) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: "firebase-uid-one",
      iat: now - 30,
      auth_time: now - 60,
      exp: now + 3600,
      email: "USER@example.com",
      ...overrides,
    }),
  ).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url");
  return `${unsigned}.${signature}`;
}

function setup() {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
  const kid = randomUUID();
  const fetcher = (async () =>
    new Response(JSON.stringify({ [kid]: publicKey }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
    })) as typeof fetch;
  return { ...keys, fetcher, kid };
}

describe("Firebase ID-token verification", () => {
  it("accepts a valid token and returns only the verified identity", async () => {
    const { privateKey, fetcher, kid } = setup();
    await expect(verifyFirebaseIdToken(tokenFor(privateKey, kid), projectId, fetcher, now)).resolves.toEqual({
      uid: "firebase-uid-one",
      email: "user@example.com",
      exp: now + 3600,
    });
  });

  it("rejects a token issued for a different Firebase project", async () => {
    const { privateKey, fetcher, kid } = setup();
    const token = tokenFor(privateKey, kid, { aud: "another-project" });
    await expect(verifyFirebaseIdToken(token, projectId, fetcher, now)).resolves.toBeNull();
  });

  it("rejects expired tokens", async () => {
    const { privateKey, fetcher, kid } = setup();
    const token = tokenFor(privateKey, kid, { exp: now - 120 });
    await expect(verifyFirebaseIdToken(token, projectId, fetcher, now)).resolves.toBeNull();
  });

  it("rejects a token whose issuer does not match the audience project", async () => {
    const { privateKey, fetcher, kid } = setup();
    const token = tokenFor(privateKey, kid, { iss: "https://securetoken.google.com/another-project" });
    await expect(verifyFirebaseIdToken(token, projectId, fetcher, now)).resolves.toBeNull();
  });

  it("rejects tokens issued in the future", async () => {
    const { privateKey, fetcher, kid } = setup();
    const token = tokenFor(privateKey, kid, { iat: now + 600 });
    await expect(verifyFirebaseIdToken(token, projectId, fetcher, now)).resolves.toBeNull();
  });

  it("rejects tokens without a valid authentication time", async () => {
    const { privateKey, fetcher, kid } = setup();
    await expect(
      verifyFirebaseIdToken(tokenFor(privateKey, kid, { auth_time: now + 600 }), projectId, fetcher, now),
    ).resolves.toBeNull();
    await expect(
      verifyFirebaseIdToken(tokenFor(privateKey, kid, { auth_time: undefined }), projectId, fetcher, now),
    ).resolves.toBeNull();
  });

  it("rejects a token with a forged signature", async () => {
    const trusted = setup();
    const attacker = setup();
    const token = tokenFor(attacker.privateKey, trusted.kid);
    await expect(verifyFirebaseIdToken(token, projectId, trusted.fetcher, now)).resolves.toBeNull();
  });

  it("rejects malformed and oversized tokens without network access", async () => {
    const fetcher = (async () => {
      throw new Error("must not fetch");
    }) as typeof fetch;
    await expect(verifyFirebaseIdToken("not-a-jwt", projectId, fetcher, now)).resolves.toBeNull();
    await expect(verifyFirebaseIdToken("x".repeat(16_385), projectId, fetcher, now)).resolves.toBeNull();
  });
});
