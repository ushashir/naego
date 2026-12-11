/**
 * Prisma row objects can contain BigInt (money columns) and Date values,
 * neither of which JSON.stringify handles by default (BigInt throws,
 * Date becomes an ISO string, which is what we want anyway). Used before
 * storing a row snapshot into AuditLog.beforeJson/afterJson.
 */
export function toJsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, val) => (typeof val === "bigint" ? val.toString() : val)),
  );
}
