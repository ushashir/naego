import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const NAEGO_APP_TEST_PASSWORD = "naego_app_test_pw";

/**
 * Runs once for the whole integration suite (docs/TESTING.md section 2):
 * one Postgres container, migrated and granted exactly like production,
 * with its connection string exposed to every test file via
 * process.env.TEST_DATABASE_URL (Vitest propagates globalSetup's env
 * changes to the worker processes that run the actual test files).
 */
export default async function setup() {
  const container = await new PostgreSqlContainer("postgres:16").start();
  const connectionString = container.getConnectionUri();

  execSync("pnpm prisma migrate deploy", {
    cwd: path.resolve(__dirname, "../.."),
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      DATABASE_URL_UNPOOLED: connectionString,
    },
    stdio: "pipe",
  });

  const grantsSql = readFileSync(path.resolve(__dirname, "../../prisma/grants.sql"), "utf8");
  const admin = new Client({ connectionString });
  await admin.connect();
  await admin.query(grantsSql);
  await admin.query(`ALTER ROLE naego_app WITH PASSWORD '${NAEGO_APP_TEST_PASSWORD}'`);
  await admin.end();

  process.env.TEST_DATABASE_URL = connectionString;
  process.env.TEST_NAEGO_APP_PASSWORD = NAEGO_APP_TEST_PASSWORD;

  return async () => {
    await container.stop();
  };
}
