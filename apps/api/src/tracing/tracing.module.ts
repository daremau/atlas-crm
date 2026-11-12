import { Inject, Module, type OnModuleDestroy } from "@nestjs/common";
import { initTracing, shutdownTracing } from "@atlas/tracing";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "../config/config.tokens.js";

/**
 * OpenTelemetry bootstrap (CRM-063, D-104; metrics CRM-064, D-105): starts the SDK once the
 * validated config exists and flushes on shutdown. Tests boot `AppModule` without an endpoint,
 * so their SDK drops spans (Noop processor); production exports to the configured OTLP
 * endpoint and serves Prometheus on `metricsPort` when set.
 */
@Module({})
export class TracingModule implements OnModuleDestroy {
  constructor(@Inject(API_CONFIG) config: ApiConfig) {
    initTracing({
      serviceName: "atlas-api",
      endpoint: config.otelExporterEndpoint,
      metricsPort: config.metricsPort,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await shutdownTracing();
  }
}
