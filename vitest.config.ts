import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30000, hookTimeout: 60000, env: { DATABASE_URL: "memory://", APP_SECRET: "test-secret-test-secret-test-secret" } },
});
