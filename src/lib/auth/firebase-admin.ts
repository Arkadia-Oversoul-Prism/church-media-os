import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { env } from "@/lib/env";
import { ServiceUnavailableError } from "@/lib/errors";

let cachedAuth: Auth | null = null;

export function firebaseAdminConfigured(): boolean {
  if (env.firebaseServiceAccountJson()) return true;
  return Boolean(env.firebaseProjectId() && env.firebaseClientEmail() && env.firebasePrivateKey());
}

function buildApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;

  const rawJson = env.firebaseServiceAccountJson();
  if (rawJson) {
    const parsed = JSON.parse(rawJson) as {
      project_id: string;
      client_email: string;
      private_key: string;
    };
    return initializeApp({
      credential: cert({
        projectId: parsed.project_id,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key.replace(/\\n/g, "\n"),
      }),
    });
  }

  return initializeApp({
    credential: cert({
      projectId: env.firebaseProjectId(),
      clientEmail: env.firebaseClientEmail(),
      privateKey: env.firebasePrivateKey(),
    }),
  });
}

export function getFirebaseAuth(): Auth {
  if (!firebaseAdminConfigured()) {
    throw new ServiceUnavailableError(
      "Firebase Admin credentials are not configured on the server. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.",
    );
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(buildApp());
  }
  return cachedAuth;
}
