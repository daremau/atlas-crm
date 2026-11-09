import { defineConfig } from "vitest/config";

// Unit tests live beside the code; Redis-backed worker tests are `*.int.test.ts` and run
// through `vitest.integration.config.ts` instead (the `checks` CI job has no Redis).
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
