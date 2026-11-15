import path from "node:path";
import { defineConfig } from "vitest/config";

// Standalone (not merged with vitest.config.mts) because mergeConfig concatenates the
// include/exclude lists, which would keep tests/live excluded.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/live/**/*.test.ts"],
    testTimeout: 300_000,
  },
});
