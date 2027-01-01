import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Some tests carry all 48 widths across all 120 walks several times over.
    testTimeout: 120_000,
  },
});
