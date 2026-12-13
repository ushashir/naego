import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/cron/cleanup/route";

describe("cron cleanup auth", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = "the-real-secret";
  });
  afterEach(() => {
    process.env.CRON_SECRET = originalSecret;
  });

  it("rejects a request with no Authorization header", async () => {
    const req = new NextRequest("http://localhost/api/cron/cleanup");
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("rejects a request with the wrong secret", async () => {
    const req = new NextRequest("http://localhost/api/cron/cleanup", {
      headers: { Authorization: "Bearer wrong-secret" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });
});
