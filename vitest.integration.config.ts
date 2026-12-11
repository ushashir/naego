import { defineConfig } from "vitest/config";
import path from "path";

// Separate from vitest.config.ts because integration tests need a real
// Postgres (via Testcontainers, see docs/TESTING.md section 2) and run
// much slower; keeping them in their own suite lets `pnpm test` stay fast.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
