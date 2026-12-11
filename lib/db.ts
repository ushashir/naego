import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { softDeleteExtension } from "@/lib/db/soft-delete-extension";

function createClient() {
  const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter }).$extends(softDeleteExtension);
}

type NaegoPrismaClient = ReturnType<typeof createClient>;

declare global {
  var __prisma: NaegoPrismaClient | undefined;
}

// Reused across hot reloads in dev and across invocations of the same
// Vercel Function instance; a fresh client per request would exhaust
// Neon's pooled connections under load.
export const prisma = globalThis.__prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}
