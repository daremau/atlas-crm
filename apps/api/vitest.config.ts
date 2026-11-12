import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// esbuild (Vitest's default transformer) drops decorator metadata, which Nest DI relies on,
// so tests are compiled with SWC instead.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      // main.ts is boot glue (NestFactory/tsx entry): untestable by unit tests, exercised by
      // every integration run instead.
      exclude: ["src/**/*.test.ts", "src/main.ts"],
    },
  },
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
