import { ConfigError, loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import { startLifecycle } from "./lifecycle.js";
import { startWorkerApp } from "./worker-app.js";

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

async function main(): Promise<void> {
  const config = loadConfigOrExit();
  const logger = createLogger({ level: config.logLevel, name: "atlas-worker" });
  // No domain handlers yet (CRM-038 registers the first); the app consumes every queue and
  // acknowledges unknown types with a warning until then.
  const app = await startWorkerApp(config, { logger });
  startLifecycle({
    log: (message) => {
      logger.info({ operation: "worker.lifecycle" }, message);
    },
    exit: (code) => {
      process.exit(code);
    },
    onShutdown: () => app.shutdown(),
  });
}

await main();
