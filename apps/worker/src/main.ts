import { ConfigError, loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";

const HEARTBEAT_INTERVAL_MS = 30_000;

function log(message: string): void {
  // Placeholder until packages/logger exists (CRM-010); no-console stays enabled.
  process.stdout.write(`${new Date().toISOString()} ${message}\n`);
}

/**
 * Registers SIGTERM/SIGINT handlers that stop the heartbeat and exit cleanly.
 * Later issues (CRM-037) extend `shutdown` to drain queues and close connections.
 */
export function registerShutdown(heartbeat: NodeJS.Timeout): void {
  const shutdown = (signal: NodeJS.Signals): void => {
    clearInterval(heartbeat);
    log(`worker stopping (${signal})`);
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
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
  const heartbeat = setInterval(() => {
    log("worker heartbeat");
  }, HEARTBEAT_INTERVAL_MS);
  registerShutdown(heartbeat);
}

main();
