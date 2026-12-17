import { env, isProduction } from "@/lib/env";
import { ServiceUnavailableError } from "@/lib/errors";
import { createLocalStorage } from "./local";
import { createS3Storage } from "./s3";
import type { StorageAdapter } from "./types";

let cached: StorageAdapter | null | undefined;

export type StorageStatus = {
  configured: boolean;
  driver: "local" | "s3" | "none";
  durable: boolean;
  message: string;
};

function build(): StorageAdapter | null {
  const driver = env.storageDriver();

  if (driver === "s3") {
    if (!env.s3Bucket() || !env.s3AccessKeyId() || !env.s3SecretAccessKey()) return null;
    return createS3Storage({
      bucket: env.s3Bucket(),
      region: env.s3Region(),
      endpoint: env.s3Endpoint(),
      accessKeyId: env.s3AccessKeyId(),
      secretAccessKey: env.s3SecretAccessKey(),
    });
  }

  if (driver === "local") return createLocalStorage(env.localStorageDir());

  if (!driver && !isProduction()) return createLocalStorage(env.localStorageDir());

  return null;
}

export function getStorage(): StorageAdapter | null {
  if (cached === undefined) cached = build();
  return cached;
}

export function requireStorage(): StorageAdapter {
  const storage = getStorage();
  if (!storage) {
    throw new ServiceUnavailableError(
      "Object storage is not configured. Set STORAGE_DRIVER=s3 with S3 credentials, or STORAGE_DRIVER=local for a labelled demo mode.",
    );
  }
  return storage;
}

export function storageStatus(): StorageStatus {
  const storage = getStorage();
  if (!storage) {
    return {
      configured: false,
      driver: "none",
      durable: false,
      message:
        "Object storage is not configured. File uploads are disabled until S3 credentials or a demo storage driver are provided.",
    };
  }
  if (storage.driver === "s3") {
    return {
      configured: true,
      driver: "s3",
      durable: true,
      message: "Files are stored in the configured S3-compatible bucket.",
    };
  }
  return {
    configured: true,
    driver: "local",
    durable: false,
    message:
      "Demo storage: files are written to the server filesystem. On Vercel this storage is ephemeral and files will not survive a redeploy.",
  };
}

export function buildStorageKey(institutionId: string, filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "").slice(-80) || "upload";
  const month = new Date().toISOString().slice(0, 7);
  return institutionId + "/" + month + "/" + crypto.randomUUID() + "-" + safe;
}
