import { ConfigError, loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import { initTracing, shutdownTracing } from "@atlas/tracing";
import { startLifecycle } from "./lifecycle.js";
import { startWorkerApp } from "./worker-app.js";
import { EventDeliveryRepository } from "./events/deliveries.js";
import { AutomationRepository } from "./automations/repository.js";
import { AutomationExecutor } from "./automations/executor.js";
import { createEventHandlers } from "./events/registry.js";
import { createServiceRoleClient } from "./events/service-client.js";
import { ImportJobRepository } from "./imports/job-repository.js";
import { createImportHandlers } from "./imports/registry.js";
import { openImportCsv } from "./imports/storage.js";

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
  // Tracing first: every job handled below should join its envelope's trace (CRM-063).
  // Metrics ride the same SDK: OTLP push when an endpoint is set, Prometheus scrape when
  // a port is set (CRM-064).
  initTracing({
    serviceName: "atlas-worker",
    endpoint: config.otelExporterEndpoint,
    metricsPort: config.metricsPort,
  });
  const logger = createLogger({
    level: config.logLevel,
    name: "atlas-worker",
    pretty: config.nodeEnv !== "production",
  });
  // The registry is built on the service-role client (D-009): every consumer query carries the
  // envelope's explicit organization_id.
  const supabase = createServiceRoleClient(config);
  const deliveries = new EventDeliveryRepository(supabase);
  const automations = new AutomationRepository(supabase, logger);
  const executor = new AutomationExecutor(supabase, logger);
  const app = await startWorkerApp(config, {
    logger,
    handlers: {
      ...createEventHandlers(deliveries, automations, executor, logger),
      ...createImportHandlers(
        {
          jobs: new ImportJobRepository(supabase),
          openCsv: (storagePath) => openImportCsv(supabase, storagePath),
        },
        logger,
      ),
    },
  });
  startLifecycle({
    log: (message) => {
      logger.info({ operation: "worker.lifecycle" }, message);
    },
    exit: (code) => {
      process.exit(code);
    },
    onShutdown: async () => {
      // Drain in-flight jobs first, then flush their spans.
      await app.shutdown();
      await shutdownTracing();
    },
  });
}

await main();
