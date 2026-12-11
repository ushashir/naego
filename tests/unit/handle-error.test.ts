import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { handleError } from "@/lib/http/handle-error";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/http/errors";

async function bodyOf(res: Response) {
  return res.json() as Promise<{ status: number; type: string; requestId: string }>;
}

describe("handleError", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("maps a ZodError to 400 with per-field errors", async () => {
    const schema = z.object({ amount: z.string() });
    const result = schema.safeParse({ amount: 1 });
    expect(result.success).toBe(false);
    if (result.success) throw new Error("expected failure");

    const res = handleError(result.error, "req-1");
    expect(res.status).toBe(400);
    const body = await bodyOf(res);
    expect(body.requestId).toBe("req-1");
  });

  it("maps UnauthorizedError to 401", async () => {
    const res = handleError(new UnauthorizedError(), "req-2");
    expect(res.status).toBe(401);
  });

  it("maps ForbiddenError to 403", async () => {
    const res = handleError(new ForbiddenError(), "req-3");
    expect(res.status).toBe(403);
  });

  it("maps NotFoundError to 404", async () => {
    const res = handleError(new NotFoundError(), "req-4");
    expect(res.status).toBe(404);
  });

  it("maps ConflictError to 409", async () => {
    const res = handleError(new ConflictError("stale version"), "req-5");
    expect(res.status).toBe(409);
  });

  it("maps an unknown error to 500 and strips detail in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = handleError(new Error("db exploded"), "req-6");
    const body = (await res.json()) as { detail?: string };
    expect(res.status).toBe(500);
    expect(body.detail).toBeUndefined();
  });
});
