import { defineConfig, devices } from "@playwright/test";

const port = process.env["WEB_PORT"] ?? "3000";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Playwright starts the API and the web app itself (and stops exactly the processes it
  // started). Local Supabase and Redis must already be running (`pnpm infra:start`).
  webServer: [
    {
      command: "pnpm --filter @atlas/api dev",
      url: `http://localhost:${process.env["API_PORT"] ?? "4000"}/health/live`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    { command: "pnpm dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
  ],
});
