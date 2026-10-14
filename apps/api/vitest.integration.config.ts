import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// Integration tests need the local stack (`pnpm infra:start && pnpm env:local`).
export default defineConfig({
  test: { include: ["test/**/*.int.test.ts"], testTimeout: 30_000, hookTimeout: 30_000 },
  plugins: [
    swc.vite({
      module: { type: "es6" },
      jsc: {
        target: "es2022",
        parser: { syntax: "typescript", decorators: true },
        transform: { decoratorMetadata: true, legacyDecorator: true },
      },
    }),
  ],
});
