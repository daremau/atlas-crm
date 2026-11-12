import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { createMetrics } from "@atlas/tracing";
import { PermanentError } from "@atlas/queue";
import { ImportCsvError } from "./csv.js";
import { DUPLICATE_EMAIL_REASON, makeImportContactsHandler } from "./handler.js";
import type { ImportJobStore } from "./handler.js";
import type { ImportJobRecord } from "./job-repository.js";
import { ImportFileMissingError } from "./storage.js";

const ORG = "11111111-1111-4111-8111-111111111111";
const IMPORT = "22222222-2222-4222-8222-222222222222";

function job(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: IMPORT,
    organizationId: ORG,
    status: "PENDING",
    storagePath: `${ORG}/imports/${IMPORT}/source.csv`,
    filename: "contacts.csv",
    ...overrides,
  };
}

function envelope(payload: unknown = { importId: IMPORT }, organizationId = ORG): JobEnvelope {
  return {
    jobId: randomUUID(),
    requestId: "req_test",
    organizationId,
    type: "import.contacts",
    payload: payload as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  };
}

function setup(options: { found?: ImportJobRecord | null } = {}) {
  const found = "found" in options ? (options.found ?? null) : job();
  let reportText: string | undefined;
  const store = {
    find: vi.fn<ImportJobStore["find"]>(() => Promise.resolve(found)),
    markProcessing: vi.fn<ImportJobStore["markProcessing"]>(() => Promise.resolve()),
    updateProgress: vi.fn<ImportJobStore["updateProgress"]>(() => Promise.resolve()),
    markCompleted: vi.fn<ImportJobStore["markCompleted"]>(() => Promise.resolve()),
    findExistingEmails: vi.fn<ImportJobStore["findExistingEmails"]>(() =>
      Promise.resolve(new Set()),
    ),
    insertBatch: vi.fn<ImportJobStore["insertBatch"]>((_org, _id, rows) =>
      Promise.resolve({ inserted: rows.length, skipped: 0 }),
    ),
    markFailed: vi.fn<ImportJobStore["markFailed"]>(() => Promise.resolve()),
    uploadRejectReport: vi.fn<ImportJobStore["uploadRejectReport"]>(
      (_org, _id, body) =>
        new Promise((resolve, reject) => {
          const chunks: Buffer[] = [];
          body.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
          body.on("end", () => {
            reportText = Buffer.concat(chunks).toString("utf8");
            resolve();
          });
          body.on("error", reject);
        }),
    ),
    removeRejectReport: vi.fn<ImportJobStore["removeRejectReport"]>(() => Promise.resolve()),
  };
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;
  return { store, logger, report: () => reportText };
}

const CSV = "first_name,email\nAda,ada@example.com\nGrace,grace@example.com\n";

describe("import.contacts handler", () => {
  it("streams a valid file, counts its rows and records progress", async () => {
    const { store, logger } = setup();
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(CSV, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.find).toHaveBeenCalledWith(ORG, IMPORT);
    expect(store.markProcessing).toHaveBeenCalledWith(ORG, IMPORT);
    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 2,
      failed: 0,
      successful: 2,
      rejectPath: null,
    });
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledOnce();
  });

  it("records inserted and rejected row counts", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const { store, logger } = setup();
      const csv = ["first_name,last_name,email", "Ada,Lovelace,ada@example.com", ",,bad"].join(
        "\n",
      );
      const handler = makeImportContactsHandler(
        store,
        () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
        logger,
        createMetrics(provider.getMeter("test-imports")),
      );
      await handler(envelope());
      await reader.forceFlush();
      const outcomes = new Map<string, number>();
      for (const batch of exporter.getMetrics()) {
        for (const scope of batch.scopeMetrics) {
          for (const metric of scope.metrics) {
            if (metric.descriptor.name !== "worker.import.rows") continue;
            for (const point of metric.dataPoints) {
              const outcome = (point.attributes as { outcome?: unknown } | undefined)?.outcome;
              const key = typeof outcome === "string" ? outcome : "unknown";
              const value = typeof point.value === "number" ? point.value : 0;
              outcomes.set(key, (outcomes.get(key) ?? 0) + value);
            }
          }
        }
      }
      expect(outcomes.get("inserted")).toBe(1);
      expect(outcomes.get("rejected")).toBe(1);
    } finally {
      await provider.shutdown();
    }
  });

  it("counts rows that fail row validation without failing the whole import", async () => {
    const { store, logger, report } = setup();
    const csv = [
      "first_name,last_name,email",
      "Ada,Lovelace,ada@example.com",
      ",,nobody@example.com",
      "Grace,Hopper,not-an-email",
      "Alan,Turing,alan@example.com",
    ].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 4,
      failed: 2,
      successful: 2,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(store.markFailed).not.toHaveBeenCalled();
    const reportText = report();
    expect(reportText).toContain("row,reason,first_name");
    expect(reportText).toContain("Enter a first or last name");
    expect(reportText).toContain("Enter a valid email address");
  });

  it("rejects a corrupt payload as permanent without touching the database", async () => {
    const { store, logger } = setup();
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([])),
      logger,
    );
    await expect(handler(envelope({ importId: "not-a-uuid" }))).rejects.toBeInstanceOf(
      PermanentError,
    );
    expect(store.find).not.toHaveBeenCalled();
  });

  it("acknowledges a missing job (the organization or import is gone)", async () => {
    const { store, logger } = setup({ found: null });
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([])),
      logger,
    );
    await handler(envelope());
    expect(store.markProcessing).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("acknowledges an already finished job without parsing again", async () => {
    for (const status of ["COMPLETED", "FAILED"] as const) {
      const { store, logger } = setup({ found: job({ status }) });
      const handler = makeImportContactsHandler(
        store,
        () => Promise.resolve(Readable.from([Buffer.from(CSV, "utf8")])),
        logger,
      );
      await handler(envelope());
      expect(store.markProcessing).not.toHaveBeenCalled();
      expect(store.updateProgress).not.toHaveBeenCalled();
    }
  });

  it("rejects a duplicate email within the file before it reaches the database", async () => {
    const { store, logger } = setup();
    const csv = [
      "first_name,last_name,email",
      "Ada,Lovelace,ada@example.com",
      "Ada,Again,ADA@example.com",
      "Grace,Hopper,grace@example.com",
    ].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 3,
      failed: 1,
      successful: 2,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    // Only the first occurrence's email is looked up; the duplicate never queries.
    expect(store.findExistingEmails).toHaveBeenCalledOnce();
    expect(store.findExistingEmails).toHaveBeenCalledWith(ORG, [
      "ada@example.com",
      "grace@example.com",
    ]);
  });

  it("rejects a duplicate of an existing active contact, in one batch lookup", async () => {
    const { store, logger } = setup();
    store.findExistingEmails.mockResolvedValueOnce(new Set(["ada@example.com"]));
    const csv = [
      "first_name,last_name,email",
      "Ada,Lovelace,ada@example.com",
      "Grace,Hopper,grace@example.com",
      "Alan,Turing,alan@example.com",
    ].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 3,
      failed: 1,
      successful: 2,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(store.findExistingEmails).toHaveBeenCalledOnce();
  });

  it("skips the insert when every row is an existing duplicate", async () => {
    const { store, logger } = setup();
    store.findExistingEmails.mockResolvedValue(new Set(["ada@example.com"]));
    const csv = ["first_name,last_name,email", "Ada,Lovelace,ada@example.com"].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 1,
      failed: 1,
      successful: 0,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(store.insertBatch).not.toHaveBeenCalled();
  });

  it("counts rows without an email as invalid, not as duplicates", async () => {
    const { store, logger, report } = setup();
    const csv = [
      "first_name,last_name,email",
      "Ada,Lovelace,",
      "Grace,Hopper,",
      "Alan,Turing,",
    ].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 3,
      failed: 3,
      successful: 0,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(store.findExistingEmails).not.toHaveBeenCalled();
    expect(store.insertBatch).not.toHaveBeenCalled();
    expect(report()).toContain("Enter an email address");
  });

  it("does not let an invalid first row make a later valid row a duplicate", async () => {
    const { store, logger } = setup();
    const csv = [
      "first_name,last_name,email",
      ",,ada@example.com",
      "Ada,Lovelace,ada@example.com",
    ].join("\n");
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    // One invalid row, then the valid row is the first occurrence of its email.
    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 2,
      failed: 1,
      successful: 1,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(store.findExistingEmails).toHaveBeenCalledWith(ORG, ["ada@example.com"]);
  });

  it("persists in batches of 500, never one round trip per row", async () => {
    const { store, logger } = setup();
    const lines = Array.from(
      { length: 1200 },
      (_, i) => `Name${String(i)},Last${String(i)},user${String(i)}@example.com`,
    );
    const csv = `first_name,last_name,email\n${lines.join("\n")}\n`;
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.insertBatch).toHaveBeenCalledTimes(3);
    expect(store.insertBatch.mock.calls.map((call) => call[2].length)).toEqual([500, 500, 200]);
    expect(store.findExistingEmails).toHaveBeenCalledTimes(3);
    expect(store.updateProgress.mock.calls.map((call) => call[2])).toEqual([
      { rows: 500, failed: 0, successful: 500 },
      { rows: 1000, failed: 0, successful: 1000 },
    ]);
    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 1200,
      failed: 0,
      successful: 1200,
      rejectPath: null,
    });
  });

  it("counts a row skipped by the unique index as a duplicate rejection", async () => {
    const { store, logger, report } = setup();
    store.insertBatch.mockResolvedValueOnce({ inserted: 1, skipped: 1 });
    store.findExistingEmails
      .mockResolvedValueOnce(new Set())
      .mockResolvedValueOnce(new Set(["ada@example.com"]));
    const csv = "first_name,last_name,email\nAda,A,ada@example.com\nGrace,G,grace@example.com\n";
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(csv, "utf8")])),
      logger,
    );
    await handler(envelope());

    expect(store.markCompleted).toHaveBeenCalledWith(ORG, IMPORT, {
      rows: 2,
      failed: 1,
      successful: 1,
      rejectPath: `${ORG}/imports/${IMPORT}/rejected-rows.csv`,
    });
    expect(report()).toContain("duplicate email");
  });

  it("exposes the reject reason used for both duplicate kinds", () => {
    expect(DUPLICATE_EMAIL_REASON).toBe("duplicate email");
  });

  it("marks a malformed CSV FAILED and throws PermanentError with the line", async () => {
    const { store, logger } = setup();
    const malformed = 'first_name,email\n"Ada,ada@example.com\n';
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(malformed, "utf8")])),
      logger,
    );
    await expect(handler(envelope())).rejects.toBeInstanceOf(PermanentError);
    expect(store.markFailed).toHaveBeenCalledOnce();
    const message = store.markFailed.mock.calls[0]?.[2] ?? "";
    expect(message).toContain("Malformed CSV");
    expect(message).toContain("line");
  });

  it("marks a missing storage object FAILED and throws PermanentError", async () => {
    const { store, logger } = setup();
    const handler = makeImportContactsHandler(
      store,
      () => Promise.reject(new ImportFileMissingError("gone")),
      logger,
    );
    await expect(handler(envelope())).rejects.toBeInstanceOf(PermanentError);
    expect(store.markFailed).toHaveBeenCalledWith(ORG, IMPORT, "gone");
  });

  it("still reports the original failure when the reject-report cleanup fails", async () => {
    const { store, logger } = setup();
    store.removeRejectReport.mockRejectedValueOnce(new Error("storage 503"));
    const malformed = 'first_name,email\n"Ada,ada@example.com\n';
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from([Buffer.from(malformed, "utf8")])),
      logger,
    );
    await expect(handler(envelope())).rejects.toBeInstanceOf(PermanentError);
    expect(store.markFailed).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("lets transient download failures retry instead of failing the job", async () => {
    const { store, logger } = setup();
    const handler = makeImportContactsHandler(
      store,
      () => Promise.reject(new Error("storage 503")),
      logger,
    );
    await expect(handler(envelope())).rejects.toThrow("storage 503");
    await expect(handler(envelope())).rejects.not.toBeInstanceOf(PermanentError);
    expect(store.markFailed).not.toHaveBeenCalled();
  });

  it("propagates a mid-stream failure so BullMQ retries", async () => {
    const { store, logger } = setup();
    function* failing(): Generator<Buffer> {
      yield Buffer.from("first_name,email\n");
      throw new Error("connection reset");
    }
    const handler = makeImportContactsHandler(
      store,
      () => Promise.resolve(Readable.from(failing())),
      logger,
    );
    await expect(handler(envelope())).rejects.toThrow();
    expect(store.markFailed).not.toHaveBeenCalled();
  });

  it("uses a parser error class for user-correctable problems", () => {
    expect(new ImportCsvError("bad")).toBeInstanceOf(Error);
  });
});
