import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestClient, truncateAll, withNaegoAppClient } from "./helpers";

describe("naego_app database role grants (docs/DATA-MODEL.md section 6)", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestClient();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await truncateAll();
  });

  it("can INSERT and SELECT on AuditLog", async () => {
    await withNaegoAppClient(async (client) => {
      const result = await client.query(
        `INSERT INTO "AuditLog" (id, action, "entityType", "requestId")
         VALUES (gen_random_uuid(), 'Test.create', 'Test', 'req-grants') RETURNING id`,
      );
      expect(result.rows).toHaveLength(1);

      const selected = await client.query(`SELECT * FROM "AuditLog" WHERE action = 'Test.create'`);
      expect(selected.rows.length).toBeGreaterThan(0);
    });
  });

  it("cannot UPDATE AuditLog", async () => {
    await withNaegoAppClient(async (client) => {
      await expect(
        client.query(`UPDATE "AuditLog" SET action = 'tampered' WHERE action = 'Test.create'`),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  it("cannot DELETE from AuditLog", async () => {
    await withNaegoAppClient(async (client) => {
      await expect(client.query(`DELETE FROM "AuditLog" WHERE action = 'Test.create'`)).rejects.toThrow(
        /permission denied/i,
      );
    });
  });

  it("can read and write ordinary tables, e.g. Fund", async () => {
    await withNaegoAppClient(async (client) => {
      const result = await client.query(
        `INSERT INTO "Fund" (id, name, style, "startDate", "updatedAt")
         VALUES (gen_random_uuid(), 'Grants Test Fund', 'PooledSavings', '2026-01-01', now())
         RETURNING id`,
      );
      expect(result.rows).toHaveLength(1);

      const updated = await client.query(
        `UPDATE "Fund" SET name = 'Renamed' WHERE id = $1 RETURNING name`,
        [result.rows[0].id],
      );
      expect(updated.rows[0].name).toBe("Renamed");
    });
  });
});
