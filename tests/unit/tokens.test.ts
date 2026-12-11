import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  signAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} from "@/lib/auth/tokens";

beforeEach(() => {
  vi.stubEnv("JWT_SECRET", "test-secret-at-least-32-bytes-long!!");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("access tokens", () => {
  it("round-trips a signed payload", async () => {
    const token = await signAccessToken({ sub: "user-1", role: "Admin", mustChangePassword: false });
    const payload = await verifyAccessToken(token);
    expect(payload).toEqual({ sub: "user-1", role: "Admin", mustChangePassword: false });
  });

  it("returns null for a garbage token", async () => {
    expect(await verifyAccessToken("not-a-jwt")).toBeNull();
  });

  it("returns null for a token signed with a different secret", async () => {
    const token = await signAccessToken({ sub: "user-1", role: "Viewer", mustChangePassword: false });
    vi.stubEnv("JWT_SECRET", "a-completely-different-secret-value");
    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("returns null once the token has expired", async () => {
    vi.useFakeTimers();
    const token = await signAccessToken({ sub: "user-1", role: "Viewer", mustChangePassword: false });
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(await verifyAccessToken(token)).toBeNull();
  });
});

describe("refresh tokens", () => {
  it("generates a token whose hash matches hashRefreshToken", () => {
    const generated = generateRefreshToken();
    expect(generated.tokenHash).toBe(hashRefreshToken(generated.token));
  });

  it("generates a different token each call", () => {
    const a = generateRefreshToken();
    const b = generateRefreshToken();
    expect(a.token).not.toBe(b.token);
  });

  it("sets an expiry about 7 days out", () => {
    const { expiresAt } = generateRefreshToken();
    const days = (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
  });
});
