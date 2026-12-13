import { PrismaClient } from "@prisma/client";
import { Client } from "pg";
import { softDeleteExtension } from "@/lib/db/soft-delete-extension";

function databaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL not set; did global-setup.ts run?");
  return url;
}

/** A vanilla Prisma client against the container, bypassing the Neon adapter (see lib/db.ts). */
export function createTestClient(): PrismaClient {
  return new PrismaClient({ datasourceUrl: databaseUrl() });
}

/**
 * The same, but with the soft-delete extension applied and cast back
 * to the plain PrismaClient type, exactly as lib/db.ts's own `db`
 * export does for the real app client (see the comment there). Use
 * this for any code under test that relies on soft delete's automatic
 * `deletedAt: null` filtering (e.g. lib/funds/*); use the plain
 * createTestClient() when a test wants to see raw, unfiltered rows.
 */
export function createExtendedTestClient(): PrismaClient {
  const client = new PrismaClient({ datasourceUrl: databaseUrl() }).$extends(softDeleteExtension);
  return client as unknown as PrismaClient;
}

/** Connects as naego_app, exactly as the deployed app would, to test its actual grants. */
export function naegoAppConnectionString(): string {
  const url = new URL(databaseUrl());
  url.username = "naego_app";
  url.password = process.env.TEST_NAEGO_APP_PASSWORD ?? "";
  return url.toString();
}

export async function withNaegoAppClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: naegoAppConnectionString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

const DATA_TABLES = [
  "ObligationSettlement",
  "Obligation",
  "Reconciliation",
  "Transaction",
  "Earmark",
  "Contributor",
  "FundMember",
  "Fund",
  "AuditLog",
  "IdempotencyKey",
  "SignInAttempt",
  "RefreshToken",
  "User",
];

export async function truncateAll(): Promise<void> {
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  await client.query(`TRUNCATE TABLE ${DATA_TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
  await client.end();
}
