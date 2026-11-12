import { defineConfig } from "vitest/config";

// Unit tests live beside the code; Redis-backed adapter tests are `*.int.test.ts` and run
// through `vitest.integration.config.ts` instead.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
    },
  },
});
