import { defineConfig } from "vitest/config";

// Unit tests live beside the code. Coverage (CRM-067) instruments `src/**/*.ts` except the
// tests themselves; run it with `pnpm test:coverage` (CI `checks` job uploads the report).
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
