import { context, propagation, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  currentTraceparent,
  extractTraceContext,
  initTracing,
  resetTracingForTests,
  shutdownTracing,
  withSpan,
} from "./index.js";

// One provider per file, registered directly: the global API accepts exactly one registration
// per process, and flushing is explicit (`forceFlush`) instead of sleeping — export runs
// through async resource detection, so assertions must wait for it deterministically.
let exporter: InMemorySpanExporter;
let provider: TracerProvider;

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  exporter = new InMemorySpanExporter();
  provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
  trace.setGlobalTracerProvider(provider);
});

afterEach(() => {
  exporter.reset();
  resetTracingForTests();
});

afterAll(async () => {
  await provider.shutdown();
  trace.disable();
  context.disable();
});

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/;

describe("traceparent propagation", () => {
  it("round-trips a span context through the header value", async () => {
    const tracer = trace.getTracer("test");
    tracer.startActiveSpan("parent", (span) => {
      const header = currentTraceparent();
      expect(header).toMatch(TRACEPARENT);
      const extracted = extractTraceContext(header);
      expect(extracted).toBeDefined();
      const remote = extracted === undefined ? undefined : trace.getSpanContext(extracted);
      expect(remote?.traceId).toBe(span.spanContext().traceId);
      expect(remote?.spanId).toBe(span.spanContext().spanId);
      span.end();
    });
    await provider.forceFlush();
    expect(exporter.getFinishedSpans()).toHaveLength(1);
  });

  it("returns undefined without a recording span and for corrupt input", () => {
    // No active span on a bare context: inject writes nothing.
    expect(currentTraceparent()).toBeUndefined();
    expect(extractTraceContext(undefined)).toBeUndefined();
    expect(extractTraceContext(null)).toBeUndefined();
    expect(extractTraceContext("")).toBeUndefined();
    expect(extractTraceContext("not-a-traceparent")).toBeUndefined();
    expect(extractTraceContext("00-tooshort-00-00")).toBeUndefined();
  });
});

describe("withSpan", () => {
  it("runs the function and returns its value", async () => {
    await expect(
      withSpan("op", { a: 1 }, (span) => {
        expect(span.spanContext().spanId).toMatch(/^[0-9a-f]{16}$/);
        return Promise.resolve("done");
      }),
    ).resolves.toBe("done");
  });

  it("records exceptions and rethrows", async () => {
    const failure = new Error("boom");
    await expect(withSpan("op", {}, () => Promise.reject(failure))).rejects.toBe(failure);
    await provider.forceFlush();
    const failed = exporter.getFinishedSpans();
    expect(failed).toHaveLength(1);
    expect(failed[0]?.status.code).toBe(SpanStatusCode.ERROR);
  });

  it("nests a child under an extracted remote parent", async () => {
    const parent = extractTraceContext("00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01");
    expect(parent).toBeDefined();
    await withSpan("child", {}, () => Promise.resolve("child-done"), parent);
    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.parentSpanContext?.spanId).toBe("bbbbbbbbbbbbbbbb");
    expect(spans[0]?.spanContext().traceId).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });
});

describe("initTracing", () => {
  it("starts without an endpoint and shuts down cleanly", async () => {
    initTracing({ serviceName: "test-no-export" });
    await shutdownTracing();
    await shutdownTracing();
  });
});
