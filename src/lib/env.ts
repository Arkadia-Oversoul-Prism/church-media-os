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

export const publicFirebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

export const firebaseClientConfigured = () =>
  Boolean(
    publicFirebaseConfig.apiKey &&
      publicFirebaseConfig.authDomain &&
      publicFirebaseConfig.projectId &&
      publicFirebaseConfig.appId,
  );
