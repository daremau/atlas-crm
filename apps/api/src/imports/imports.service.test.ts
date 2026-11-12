import { describe, expect, it, vi } from "vitest";
import { jobEnvelopeSchema, importJobSchema } from "@atlas/contracts";
import type { ImportJob } from "@atlas/contracts";
import type { JobQueue } from "@atlas/queue";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { RequestUser } from "../auth/request-user.js";
import type { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { ImportsService } from "./imports.service.js";
import type { ImportRecord } from "./imports.repository.js";
import type { ImportsRepository } from "./imports.repository.js";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const IMPORT_ID = "33333333-3333-4333-8333-333333333333";

function job(overrides: Partial<ImportJob> = {}): ImportJob {
  return importJobSchema.parse({
    id: IMPORT_ID,
    organizationId: ORG_ID,
    createdBy: USER_ID,
    filename: "contacts.csv",
    status: "PENDING",
    totalRows: null,
    processedRows: 0,
    successfulRows: 0,
    failedRows: 0,
    rejectPath: null,
    error: null,
    createdAt: "2026-11-09T10:00:00.000Z",
    startedAt: null,
    completedAt: null,
    ...overrides,
  });
}

function record(overrides: Partial<ImportJob> = {}): ImportRecord {
  return {
    job: job(overrides),
    storagePath: `${ORG_ID}/imports/${IMPORT_ID}/source.csv`,
    createdAtRaw: "2026-11-09 10:00:00.123456+00",
  };
}

function user(): RequestUser {
  return { id: USER_ID, email: "ada@example.com", accessToken: "token" };
}

function setup() {
  const supabase = { forUser: () => ({}) } as unknown as SupabaseClientFactory;
  const imports = {
    create: vi.fn<ImportsRepository["create"]>(() => Promise.resolve(record())),
    findById: vi.fn<ImportsRepository["findById"]>(() => Promise.resolve(record())),
    list: vi.fn<ImportsRepository["list"]>(() => Promise.resolve([record()])),
    fail: vi.fn<ImportsRepository["fail"]>(() =>
      Promise.resolve(record({ status: "FAILED", completedAt: "2026-11-09T10:01:00Z" })),
    ),
    upload: vi.fn<ImportsRepository["upload"]>(() => Promise.resolve()),
    signRejectReport: vi.fn<ImportsRepository["signRejectReport"]>(() =>
      Promise.resolve({
        url: "https://signed.example/rejects.csv",
        expiresAt: "2026-11-09T10:02:00Z",
      }),
    ),
  };
  const published: { queue: string; envelope: unknown }[] = [];
  const queue = {
    publish: vi.fn<(queue: string, envelope: unknown) => Promise<void>>((queueName, envelope) => {
      published.push({ queue: queueName, envelope });
      return Promise.resolve();
    }),
  };
  const logger = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const service = new ImportsService(
    supabase,
    imports as unknown as ImportsRepository,
    queue as unknown as JobQueue,
    logger as unknown as PinoLogger,
  );
  return { service, imports, queue, logger, published };
}

const file = {
  originalname: "contacts.csv",
  mimetype: "text/csv",
  size: 37,
  buffer: Buffer.from("first_name,email\nAda,ada@example.com\n", "utf8"),
};

describe("ImportsService.create", () => {
  it("records, uploads and enqueues with a full envelope", async () => {
    const { service, imports, published } = setup();
    const created = await service.create(user(), ORG_ID, "req_abc", file);

    expect(created).toEqual(job());
    expect(imports.create).toHaveBeenCalledWith(expect.anything(), ORG_ID, "contacts.csv");
    expect(imports.upload).toHaveBeenCalledWith(
      expect.anything(),
      `${ORG_ID}/imports/${IMPORT_ID}/source.csv`,
      file.buffer,
    );
    expect(published).toHaveLength(1);
    expect(published[0]?.queue).toBe("imports");
    const envelope = jobEnvelopeSchema.parse(published[0]?.envelope);
    expect(envelope).toMatchObject({
      jobId: IMPORT_ID,
      requestId: "req_abc",
      organizationId: ORG_ID,
      type: "import.contacts",
      payload: { importId: IMPORT_ID },
    });
    expect(envelope.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("rejects an invalid upload before creating a record", async () => {
    const { service, imports } = setup();
    await expect(
      service.create(user(), ORG_ID, "req_abc", { ...file, mimetype: "image/png" }),
    ).rejects.toMatchObject({ code: "IMPORT_FILE_INVALID" });
    expect(imports.create).not.toHaveBeenCalled();
    expect(imports.upload).not.toHaveBeenCalled();
  });

  it("marks the record FAILED and answers 502 when the upload fails", async () => {
    const { service, imports, queue } = setup();
    imports.upload.mockRejectedValueOnce(new Error("storage down"));
    await expect(service.create(user(), ORG_ID, "req_abc", file)).rejects.toMatchObject({
      code: "IMPORT_START_FAILED",
    });
    expect(imports.fail).toHaveBeenCalledWith(
      expect.anything(),
      ORG_ID,
      IMPORT_ID,
      expect.stringContaining("could not be started"),
    );
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it("marks the record FAILED and answers 502 when the queue is down", async () => {
    const { service, imports, queue } = setup();
    queue.publish.mockRejectedValueOnce(new Error("redis down"));
    await expect(service.create(user(), ORG_ID, "req_abc", file)).rejects.toMatchObject({
      code: "IMPORT_START_FAILED",
    });
    expect(imports.fail).toHaveBeenCalled();
  });

  it("still answers 502 when even the failure marker cannot be written", async () => {
    const { service, imports, logger } = setup();
    imports.upload.mockRejectedValueOnce(new Error("storage down"));
    imports.fail.mockRejectedValueOnce(new Error("database down"));
    await expect(service.create(user(), ORG_ID, "req_abc", file)).rejects.toBeInstanceOf(
      DomainError,
    );
    expect(logger.error).toHaveBeenCalledTimes(2);
  });
});

describe("ImportsService reads", () => {
  it("get returns the job and 404s when the repository has no row", async () => {
    const { service, imports } = setup();
    expect(await service.get(user(), ORG_ID, IMPORT_ID)).toEqual(job());
    imports.findById.mockResolvedValueOnce(null);
    await expect(service.get(user(), ORG_ID, IMPORT_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("list asks for one extra row and mints a cursor only when there is a next page", async () => {
    const { service, imports } = setup();
    const first = await service.list(user(), ORG_ID, { limit: 1 });
    expect(imports.list).toHaveBeenCalledWith(expect.anything(), ORG_ID, 2, undefined);
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeNull();

    imports.list.mockResolvedValueOnce([
      record(),
      record({ id: "44444444-4444-4444-8444-444444444444" }),
    ]);
    const page = await service.list(user(), ORG_ID, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
  });

  it("rejects a tampered cursor with 400 before querying", async () => {
    const { service, imports } = setup();
    await expect(
      service.list(user(), ORG_ID, { limit: 25, cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(imports.list).not.toHaveBeenCalled();
  });
});

describe("ImportsService.rejectReport", () => {
  it("signs the stored report when the job has one", async () => {
    const { service, imports } = setup();
    imports.findById.mockResolvedValueOnce(
      record({ rejectPath: `${ORG_ID}/imports/${IMPORT_ID}/rejected-rows.csv` }),
    );
    const report = await service.rejectReport(user(), ORG_ID, IMPORT_ID);
    expect(report).toEqual({
      url: "https://signed.example/rejects.csv",
      expiresAt: "2026-11-09T10:02:00Z",
    });
    expect(imports.signRejectReport).toHaveBeenCalledWith(
      expect.anything(),
      `${ORG_ID}/imports/${IMPORT_ID}/rejected-rows.csv`,
    );
  });

  it("404s when the job has no report and when signing finds nothing", async () => {
    const { service, imports } = setup();
    await expect(service.rejectReport(user(), ORG_ID, IMPORT_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(imports.signRejectReport).not.toHaveBeenCalled();

    imports.findById.mockResolvedValueOnce(
      record({ rejectPath: `${ORG_ID}/imports/${IMPORT_ID}/rejected-rows.csv` }),
    );
    imports.signRejectReport.mockResolvedValueOnce(null);
    await expect(service.rejectReport(user(), ORG_ID, IMPORT_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
