import { generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";

export function createSigningContext() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = randomUUID();
  const certificate = publicKey.export({ type: "spki", format: "pem" }).toString();
  const certFetcher = (async () =>
    new Response(JSON.stringify({ [kid]: certificate }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
    })) as typeof fetch;

  return { privateKey, kid, certificate, certFetcher };
}

export function signFirebaseToken(
  privateKey: KeyObject,
  kid: string,
  {
    projectId,
    uid = "firebase-uid-one",
    now = Math.floor(Date.now() / 1000),
    overrides = {},
  }: {
    projectId: string;
    uid?: string;
    now?: number;
    overrides?: Record<string, unknown>;
  },
) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: uid,
      iat: now - 30,
      auth_time: now - 60,
      exp: now + 3600,
      email: `${uid}@example.com`,
      ...overrides,
    }),
  ).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url");
  return `${unsigned}.${signature}`;
}
