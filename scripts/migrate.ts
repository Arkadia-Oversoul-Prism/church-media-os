import { execFileSync } from "node:child_process";
import "dotenv/config";
import { assertSafeDatabaseUrl, resolveDatabaseUrl, UnsafeDatabaseError } from "../src/lib/db/safety";

try {
  process.env.DATABASE_URL = resolveDatabaseUrl();
  const target = assertSafeDatabaseUrl();
  console.log(`[db-guard] Applying migrations to "${target.databaseName}" on ${target.host}`);
  execFileSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit" });
} catch (error) {
  if (error instanceof UnsafeDatabaseError) {
    console.error(`[db-guard] ${error.message}`);
    process.exit(1);
  }
  throw error;
}
