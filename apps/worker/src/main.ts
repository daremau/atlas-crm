import { ConfigError, loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { startLifecycle } from "./lifecycle.js";

function log(message: string): void {
  // Placeholder until packages/logger exists (CRM-010); no-console stays enabled.
  process.stdout.write(`${new Date().toISOString()} ${message}\n`);
}

/** Fail fast: an invalid environment stops the process before any work starts. */
function loadConfigOrExit(): WorkerConfig {
  try {
    loadEnvFileIfPresent();
    return loadWorkerConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

function main(): void {
  const config = loadConfigOrExit();
  log(`worker started (env=${config.nodeEnv}, logLevel=${config.logLevel})`);
  startLifecycle({ log, exit: (code) => process.exit(code) });
}

main();
