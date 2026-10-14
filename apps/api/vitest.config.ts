import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// esbuild (Vitest's default transformer) drops decorator metadata, which Nest DI relies on,
// so tests are compiled with SWC instead.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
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
