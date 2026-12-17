import "dotenv/config";
import { mkdirSync } from "node:fs";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://cmo:cmo_dev_password@127.0.0.1:5432/church_media_os_test?schema=public";

const databaseName = new URL(TEST_DATABASE_URL).pathname.replace(/^\//, "");
if (!databaseName.endsWith("_test")) {
  throw new Error(`Refusing to run tests against "${databaseName}": the database name must end with "_test".`);
}

process.env.CHURCH_MEDIA_OS_DATABASE_URL = TEST_DATABASE_URL;
process.env.STORAGE_DRIVER = "local";
process.env.LOCAL_STORAGE_DIR = ".data/test-uploads";
process.env.INSTITUTION_SETUP_SECRET ??= "test-setup-secret-0123456789";

mkdirSync(".data/test-uploads", { recursive: true });
