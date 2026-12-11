import { SignJWT, jwtVerify } from "jose";

/**
 * Edge-compatible (uses only jose + Web Crypto), unlike refresh-token.ts
 * (node:crypto): middleware.ts runs on the Edge runtime and only needs
 * to verify an access token, so it imports this module, not tokens.ts
 * as a whole, to keep node:crypto out of its bundle (webpack otherwise
 * fails the build with an unhandled "node:crypto" scheme error, hit
 * while building this).
 */

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

function secretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return new TextEncoder().encode(secret);
}

export type Role = "Admin" | "Viewer";

export type AccessTokenPayload = {
  sub: string;
  role: Role;
  mustChangePassword: boolean;
};

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secretKey());
}

/** Returns null for a missing, expired, or tampered token rather than throwing. */
export async function verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (
      typeof payload.sub !== "string" ||
      (payload.role !== "Admin" && payload.role !== "Viewer") ||
      typeof payload.mustChangePassword !== "boolean"
    ) {
      return null;
    }
    return { sub: payload.sub, role: payload.role, mustChangePassword: payload.mustChangePassword };
  } catch {
    return null;
  }
}
