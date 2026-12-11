import { randomBytes, createHash } from "node:crypto";

export {
  ACCESS_TOKEN_TTL_SECONDS,
  signAccessToken,
  verifyAccessToken,
  type Role,
  type AccessTokenPayload,
} from "./access-token";

/**
 * Node-only (uses node:crypto): re-exports the Edge-compatible access
 * token functions from access-token.ts alongside these, so most
 * callers (route handlers, which run in the Node runtime) can import
 * everything from one place. middleware.ts, which runs on the Edge
 * runtime, imports access-token.ts directly instead, to keep
 * node:crypto out of its bundle.
 */

export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type GeneratedRefreshToken = {
  /** The raw value to put in the cookie; never stored. */
  token: string;
  /** What actually goes in RefreshToken.tokenHash. */
  tokenHash: string;
  expiresAt: Date;
};

export function generateRefreshToken(): GeneratedRefreshToken {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashRefreshToken(token), expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) };
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
