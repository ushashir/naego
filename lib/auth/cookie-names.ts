/**
 * Just the cookie names, with no other imports, so middleware.ts (Edge
 * runtime) can use them without pulling in session.ts's dependencies
 * (lib/db.ts's Prisma client, node:crypto via tokens.ts).
 */
export const ACCESS_COOKIE = "naego_access";
export const REFRESH_COOKIE = "naego_refresh";
