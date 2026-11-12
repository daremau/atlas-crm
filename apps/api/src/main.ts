import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ConfigError, loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import type { ApiConfig } from "@atlas/config";
import { initTracing } from "@atlas/tracing";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";
import { OutboxDispatcher } from "./outbox/outbox-dispatcher.js";

/** Fail fast: an invalid environment stops the process before Nest boots. */
function loadConfigOrExit(): ApiConfig {
  try {
    loadEnvFileIfPresent();
    return loadApiConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function bootstrap(): Promise<void> {
  const config = loadConfigOrExit();
  // Tracing first: services create spans from boot, and the shutdown below flushes them.
  initTracing({
    serviceName: "atlas-api",
    endpoint: config.otelExporterEndpoint,
    metricsPort: config.metricsPort,
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
  });
  configureApp(app);
  app.enableShutdownHooks();

  await app.listen(config.port);
  app.get(Logger).log(`API listening on ${await app.getUrl()}`, "Bootstrap");
  // The outbox dispatcher is a process-level loop, not a route: tests boot AppModule directly
  // and drive dispatchOnce, so only the real process starts ticking (graceful via shutdown hooks).
  app.get(OutboxDispatcher).start();
}

await bootstrap();
