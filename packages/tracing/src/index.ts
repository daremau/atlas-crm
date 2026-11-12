import { SpanStatusCode, context, propagation, trace } from "@opentelemetry/api";
import type { Attributes, Context, Span } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor, NoopSpanProcessor } from "@opentelemetry/sdk-trace";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

export interface TracingOptions {
  /** `atlas-api` / `atlas-worker`: shows up as the service in every backend. */
  serviceName: string;
  /**
   * OTLP/HTTP endpoint (e.g. `http://localhost:4318`). Omitted or undefined: spans are still
   * created (so code paths stay identical) but dropped instead of exported.
   */
  endpoint?: string | undefined;
}

let sdk: NodeSDK | undefined;

/**
 * Boots the OpenTelemetry SDK for the process (CRM-063). Call once in `main.ts` before any
 * work starts. Without an endpoint the SDK installs a no-op processor: spans are still created
 * with valid contexts (so propagation and `currentTraceparent()` work everywhere) but nothing
 * leaves the process. The exporter path batches to OTLP/HTTP.
 */
export function initTracing(options: TracingOptions): void {
  if (sdk !== undefined) return;
  sdk = new NodeSDK({
    serviceName: options.serviceName,
    spanProcessors: [
      options.endpoint === undefined
        ? new NoopSpanProcessor()
        : new BatchSpanProcessor({
            exporter: new OTLPTraceExporter({ url: `${options.endpoint}/v1/traces` }),
          }),
    ],
  });
  sdk.start();
}

/** Flushes pending spans (worker shutdown, API module destroy). Safe to call when never started. */
export async function shutdownTracing(): Promise<void> {
  if (sdk === undefined) return;
  await sdk.shutdown();
  sdk = undefined;
}

/** For tests that need a fresh SDK per case. */
export function resetTracingForTests(): void {
  sdk = undefined;
}

/**
 * Runs `fn` inside a span, recording exceptions and marking the span failed before rethrowing.
 * Without an initialized SDK the tracer is a no-op and `fn` simply runs — production tracing
 * never changes control flow.
 */
export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span) => Promise<T>,
  parent?: Context,
): Promise<T> {
  const tracer = trace.getTracer("atlas-crm");
  return tracer.startActiveSpan(name, { attributes }, parent ?? context.active(), async (span) => {
    try {
      return await fn(span);
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      span.end();
    }
  });
}

/**
 * Serializes the current span context as a W3C `traceparent` header value, for envelopes and
 * outbox rows. Returns undefined when no span is recording (no SDK, or outside any span), in
 * which case callers mint or omit the id — never fake a trace.
 */
export function currentTraceparent(): string | undefined {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  const value = carrier["traceparent"];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Rebuilds the remote context from a stored `traceparent`. Returns undefined for missing or
 * malformed values, so callers start a root span instead of crashing on corrupt data.
 */
export function extractTraceContext(traceparent: string | null | undefined): Context | undefined {
  if (typeof traceparent !== "string" || traceparent.length === 0) return undefined;
  const extracted = propagation.extract(context.active(), { traceparent });
  const spanContext = trace.getSpanContext(extracted);
  if (spanContext === undefined || !trace.isSpanContextValid(spanContext)) return undefined;
  return extracted;
}
