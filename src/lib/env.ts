const truthy = (value: string | undefined) => value === "true" || value === "1";

export const isProduction = () => process.env.NODE_ENV === "production";

export const env = {
  appUrl: () => process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  authSecret: () => process.env.AUTH_SECRET ?? "",
  demoModeRequested: () => truthy(process.env.AUTH_DEMO_MODE),
  demoAccessCode: () => process.env.DEMO_ACCESS_CODE ?? "",
  setupSecret: () => process.env.INSTITUTION_SETUP_SECRET ?? "",
  storageDriver: () => (process.env.STORAGE_DRIVER ?? "").toLowerCase(),
  localStorageDir: () => process.env.LOCAL_STORAGE_DIR ?? ".data/uploads",
  maxUploadBytes: () => Number(process.env.MAX_UPLOAD_BYTES ?? 20 * 1024 * 1024),
  firebaseProjectId: () => process.env.FIREBASE_PROJECT_ID ?? "",
  /** Arkadia One platform origin for the read-only integration adapter. Empty disables the adapter. */
  arkadiaPlatformBaseUrl: () => (process.env.ARKADIA_PLATFORM_BASE_URL ?? "").trim(),
  firebaseClientEmail: () => process.env.FIREBASE_CLIENT_EMAIL ?? "",
  firebasePrivateKey: () => (process.env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n"),
  firebaseServiceAccountJson: () => process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? "",
  s3Bucket: () => process.env.S3_BUCKET ?? "",
  s3Region: () => process.env.S3_REGION ?? "auto",
  s3Endpoint: () => process.env.S3_ENDPOINT ?? "",
  s3AccessKeyId: () => process.env.S3_ACCESS_KEY_ID ?? "",
  s3SecretAccessKey: () => process.env.S3_SECRET_ACCESS_KEY ?? "",
  s3PublicBaseUrl: () => process.env.S3_PUBLIC_BASE_URL ?? "",
};

export type FirebasePublicConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
};

export function firebasePublicConfig(): FirebasePublicConfig {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
  };
}

export type FirebaseIdentityConfig =
  | { ok: true; projectId: string; client: FirebasePublicConfig }
  | {
      ok: false;
      code: "server-project-missing" | "client-incomplete" | "project-mismatch" | "auth-domain-mismatch";
      detail: string;
    };

/**
 * The browser SDK and the server verifier must address the same Firebase project.
 * The server project is authoritative; a client configuration for another project
 * is rejected rather than silently verified against a different audience.
 */
export function firebaseIdentityConfig(): FirebaseIdentityConfig {
  const serverProjectId = env.firebaseProjectId();
  if (!serverProjectId) {
    return { ok: false, code: "server-project-missing", detail: "FIREBASE_PROJECT_ID is not set." };
  }

  const client = firebasePublicConfig();
  if (!client.apiKey || !client.authDomain || !client.projectId || !client.appId) {
    return {
      ok: false,
      code: "client-incomplete",
      detail: "NEXT_PUBLIC_FIREBASE_API_KEY, AUTH_DOMAIN, PROJECT_ID and APP_ID must all be set.",
    };
  }

  if (client.projectId !== serverProjectId) {
    return {
      ok: false,
      code: "project-mismatch",
      detail: `Client project "${client.projectId}" does not match FIREBASE_PROJECT_ID "${serverProjectId}".`,
    };
  }

  if (client.authDomain.endsWith(".firebaseapp.com") && client.authDomain !== `${serverProjectId}.firebaseapp.com`) {
    return {
      ok: false,
      code: "auth-domain-mismatch",
      detail: `Auth domain "${client.authDomain}" does not belong to project "${serverProjectId}".`,
    };
  }

  return { ok: true, projectId: serverProjectId, client };
}
