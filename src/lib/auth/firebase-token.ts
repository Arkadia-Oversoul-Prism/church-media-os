import { createVerify } from "node:crypto";

const GOOGLE_SECURE_TOKEN_CERTS =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const MAX_TOKEN_LENGTH = 16_384;
const CLOCK_SKEW_SECONDS = 60;

type FirebaseClaims = {
  uid: string;
  email?: string;
  exp: number;
};

type CertificateResponse = {
  certificates: Record<string, string>;
  expiresAt: number;
};

let certificateCache: CertificateResponse | null = null;

function decodeSegment<T>(segment: string): T {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
}

async function getCertificates(fetcher: typeof fetch, kid: string): Promise<Record<string, string>> {
  if (certificateCache && certificateCache.expiresAt > Date.now() && certificateCache.certificates[kid]) {
    return certificateCache.certificates;
  }

  const response = await fetcher(GOOGLE_SECURE_TOKEN_CERTS, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Firebase signing certificates are unavailable.");

  const certificates = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get("cache-control") ?? "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] ?? 300);
  certificateCache = {
    certificates,
    expiresAt: Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000,
  };
  return certificates;
}

/**
 * Verify a Firebase Authentication ID token without a service-account private key.
 * Firebase signs ID tokens with Google's public keys; no privileged Admin SDK
 * credential is required to verify issuer, audience, expiry and signature.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  fetcher: typeof fetch = fetch,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<FirebaseClaims | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH || !projectId) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = decodeSegment<{ alg?: string; kid?: string }>(parts[0]);
    const claims = decodeSegment<Record<string, unknown>>(parts[1]);

    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    if (claims.aud !== projectId) return null;
    if (claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof claims.sub !== "string" || claims.sub.length < 1 || claims.sub.length > 128) return null;
    if (typeof claims.exp !== "number" || claims.exp <= nowSeconds - CLOCK_SKEW_SECONDS) return null;
    if (typeof claims.iat !== "number" || claims.iat > nowSeconds + CLOCK_SKEW_SECONDS) return null;
    if (typeof claims.auth_time !== "number" || claims.auth_time > nowSeconds + CLOCK_SKEW_SECONDS) return null;

    const certificates = await getCertificates(fetcher, header.kid);
    const certificate = certificates[header.kid];
    if (!certificate) return null;

    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    if (!verifier.verify(certificate, Buffer.from(parts[2], "base64url"))) return null;

    return {
      uid: claims.sub,
      email: typeof claims.email === "string" ? claims.email.toLowerCase() : undefined,
      exp: claims.exp,
    };
  } catch {
    return null;
  }
}
