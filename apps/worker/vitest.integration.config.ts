import { defineConfig } from "vitest/config";

// Worker integration tests need local Redis (`pnpm infra:start`).
export default defineConfig({
  test: {
    include: ["test/**/*.int.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    execArgv: ["--expose-gc"],
  },
});
