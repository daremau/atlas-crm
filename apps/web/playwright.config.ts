import { defineConfig, devices } from "@playwright/test";

const port = process.env["WEB_PORT"] ?? "3000";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  // One retry on CI only: it absorbs cold-start flakes (first tests while the stack warms
  // up) without masking real regressions — a genuine bug fails the retry deterministically.
  // Traces upload on failure via the CI artifact step.
  retries: process.env["CI"] === "true" ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Playwright starts the API and the web app itself (and stops exactly the processes it
  // started). Local Supabase and Redis must already be running (`pnpm infra:start`).
  // Readiness (not just liveness) gates the run: /health/ready answers 200 only when
  // Postgres and Redis answer through the API, so the first tests never run against a
  // half-started backend. Local runs use the dev servers; CI sets E2E_PROD=1 to serve the
  // production builds instead (no JIT compile storms on slow runners — run `pnpm build` first).
  webServer: [
    {
      command:
        process.env["E2E_PROD"] === "1"
          ? "pnpm --filter @atlas/api start"
          : "pnpm --filter @atlas/api dev",
      url: `http://localhost:${process.env["API_PORT"] ?? "4000"}/health/ready`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: process.env["E2E_PROD"] === "1" ? "pnpm start" : "pnpm dev",
      url: baseURL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
