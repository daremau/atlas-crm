import { defineConfig } from "vitest/config";

// Unit tests live beside the code; Redis-backed worker tests are `*.int.test.ts` and run
// through `vitest.integration.config.ts` instead (the `checks` CI job has no Redis).
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      // main.ts is boot glue (tsx entry): untestable by unit tests, exercised by every
      // integration run instead.
      exclude: ["src/**/*.test.ts", "src/main.ts"],
    },
  },
});
