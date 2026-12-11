-- Creates (idempotently) the two database roles from docs/DATA-MODEL.md
-- section 6, and grants each exactly what it needs:
--   naego_app      used by the running application
--   naego_migrator used only by `prisma migrate deploy` and local migrations
--
-- Run this once against a fresh database, and again after any migration
-- that adds a table naego_app should NOT get full default access to (new
-- append-only tables need the same narrower treatment AuditLog gets below).
-- Not a Prisma migration itself (see docs/TESTING.md section 2): it creates
-- cluster-level roles, which is a different concern from the app's own
-- schema, and it is applied the same way in every environment (a fresh
-- Testcontainers database for tests, a fresh Neon branch for production).
--
-- Neither role is given a password here; a committed file is not where a
-- real credential belongs. Set one with
--   ALTER ROLE naego_app WITH PASSWORD '...';
-- after running this, then build that into the connection string used for
-- DATABASE_URL (naego_app) and DATABASE_URL_UNPOOLED (naego_migrator). See
-- docs/RUNBOOK.md.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'naego_app') THEN
    CREATE ROLE naego_app WITH LOGIN;
  END IF;

  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'naego_migrator') THEN
    CREATE ROLE naego_migrator WITH LOGIN CREATEDB;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO naego_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO naego_app;
GRANT SELECT, USAGE ON ALL SEQUENCES IN SCHEMA public TO naego_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO naego_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, USAGE ON SEQUENCES TO naego_app;

-- The one exception: naego_app can create and read audit rows, but can
-- never alter or erase history, even from a bug or a compromised process.
REVOKE UPDATE, DELETE ON "AuditLog" FROM naego_app;
GRANT SELECT, INSERT ON "AuditLog" TO naego_app;

GRANT ALL ON SCHEMA public TO naego_migrator;
GRANT ALL ON ALL TABLES IN SCHEMA public TO naego_migrator;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO naego_migrator;
