import "dotenv/config";
import { inspectDatabaseUrl, UnsafeDatabaseError } from "../src/lib/db/safety";

try {
  const target = inspectDatabaseUrl(process.env.CHURCH_MEDIA_OS_DATABASE_URL?.trim() || process.env.DATABASE_URL);
  console.log(
    `[db-guard] OK — database "${target.databaseName}" on ${target.host} (${target.isLocal ? "local" : "remote"})`,
  );
} catch (error) {
  if (error instanceof UnsafeDatabaseError) {
    console.error(`[db-guard] ${error.message}`);
    process.exit(1);
  }
  throw error;
}
