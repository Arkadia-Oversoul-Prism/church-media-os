import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { StorageAdapter } from "./types";

function resolveKey(baseDir: string, key: string): string {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, key);
  if (!target.startsWith(root + path.sep)) {
    throw new Error("Invalid storage key");
  }
  return target;
}

/**
 * Local demo storage. It is intentionally not durable on Vercel: serverless
 * filesystems are ephemeral, and the UI labels records written here.
 */
export function createLocalStorage(baseDir: string): StorageAdapter {
  return {
    driver: "local",
    durable: false,
    async put({ key, data }) {
      const target = resolveKey(baseDir, key);
      await mkdir(path.dirname(target), { recursive: true });
      const temp = target + "." + Date.now() + ".tmp";
      await writeFile(temp, data);
      await rename(temp, target);
    },
    async get(key) {
      const target = resolveKey(baseDir, key);
      try {
        const info = await stat(target);
        const buffer = await readFile(target);
        return {
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(buffer));
              controller.close();
            },
          }),
          size: info.size,
        };
      } catch {
        return null;
      }
    },
    async stat(key) {
      try {
        const info = await stat(resolveKey(baseDir, key));
        return { size: info.size };
      } catch {
        return null;
      }
    },
    async remove(key) {
      try {
        await unlink(resolveKey(baseDir, key));
      } catch {
        // Removing a missing object is a no-op.
      }
    },
  };
}
