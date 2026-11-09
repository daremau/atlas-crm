import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ImportJobRepository } from "../src/imports/job-repository.js";
import { makeImportContactsHandler } from "../src/imports/handler.js";
import { parseContactCsv } from "../src/imports/csv.js";
import { IMPORT_BUCKET, openImportCsv } from "../src/imports/storage.js";
import { cleanupTestUsers, createTestOrg, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestOrg, TestUser } from "@atlas/testing";
import type { JobEnvelope } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";

// CRM-041 against the real stack: a job row created through the service role, a real object in the
// private bucket, and the real handler streaming it through the Storage API. Every assertion about
// the row is read behind the handler's back (service role), like the API's import tests.
const logger: Logger = createLogger({
  level: "fatal",
  destination: { write: () => undefined },
});

let owner: TestUser;
let otherOwner: TestUser;
let org: TestOrg;
let otherOrg: TestOrg;
const uploaded: string[] = [];

const admin = () => getAdminClient();

function handler() {
  return makeImportContactsHandler(
    new ImportJobRepository(admin()),
    (storagePath) => openImportCsv(admin(), storagePath),
    logger,
  );
}

function envelope(organizationId: string, importId: string): JobEnvelope {
  return {
    jobId: randomUUID(),
    requestId: "req_import_worker",
    organizationId,
    type: "import.contacts",
    payload: { importId },
    createdAt: new Date().toISOString(),
  };
}

async function seedJob(
  organizationId: string,
  createdBy: string,
  filename: string,
  csv: string | Buffer,
): Promise<{ id: string; storagePath: string }> {
  const { data, error } = await admin()
    .from("import_jobs")
    .insert({ organization_id: organizationId, created_by: createdBy, filename })
    .select("id, storage_path")
    .single();
  expect(error).toBeNull();
  expect(data?.storage_path).not.toBeNull();
  const storagePath = data?.storage_path ?? "";
  const upload = await admin()
    .storage.from(IMPORT_BUCKET)
    .upload(storagePath, csv, { contentType: "text/csv" });
  expect(upload.error).toBeNull();
  uploaded.push(storagePath);
  return { id: data?.id ?? "", storagePath };
}

async function readJob(id: string) {
  const { data, error } = await admin()
    .from("import_jobs")
    .select(
      "status, total_rows, processed_rows, failed_rows, successful_rows, error, started_at, completed_at",
    )
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

beforeAll(async () => {
  [owner, otherOwner] = await Promise.all([
    createTestUser({ displayName: "Worker Import Owner" }),
    createTestUser({ displayName: "Worker Import Other" }),
  ]);
  [org, otherOrg] = await Promise.all([
    createTestOrg(owner, { name: "Worker Import Org" }),
    createTestOrg(otherOwner, { name: "Worker Import Other Org" }),
  ]);
});

afterAll(async () => {
  if (uploaded.length > 0) {
    await admin().storage.from(IMPORT_BUCKET).remove(uploaded);
  }
  await cleanupTestUsers();
});

describe("import.contacts handler (real Storage + database)", () => {
  it("streams a real CSV, counts the rows and records progress", async () => {
    const csv =
      "first_name,last_name,email\nAda,Lovelace,ada@example.com\nGrace,Hopper,grace@example.com\n";
    const job = await seedJob(org.id, owner.id, "contacts.csv", csv);

    await handler()(envelope(org.id, job.id));

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "PROCESSING",
      total_rows: 2,
      processed_rows: 2,
      failed_rows: 0,
      error: null,
    });
    expect(row?.started_at).not.toBeNull();
  });

  it("counts invalid rows as rejects but keeps the job processing", async () => {
    const csv = [
      "first_name,last_name,email",
      "Ada,Lovelace,ada@example.com",
      ",,nobody@example.com",
      "Grace,Hopper,not-an-email",
    ].join("\n");
    const job = await seedJob(org.id, owner.id, "mixed.csv", csv);

    await handler()(envelope(org.id, job.id));

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "PROCESSING",
      total_rows: 3,
      processed_rows: 3,
      failed_rows: 2,
      successful_rows: 0,
      error: null,
    });
  });

  it("marks a malformed CSV FAILED with a clear, line-bearing error and does not retry", async () => {
    const malformed = 'first_name,email\n"Ada,ada@example.com\n';
    const job = await seedJob(org.id, owner.id, "broken.csv", malformed);

    await expect(handler()(envelope(org.id, job.id))).rejects.toBeInstanceOf(PermanentError);

    const row = await readJob(job.id);
    expect(row?.status).toBe("FAILED");
    expect(row?.error).toContain("Malformed CSV");
    expect(row?.error).toContain("line");
    expect(row?.completed_at).not.toBeNull();
  });

  it("acknowledges a job that belongs to another organization without touching it", async () => {
    const job = await seedJob(
      otherOrg.id,
      otherOwner.id,
      "other.csv",
      "first_name,email\nA,a@x.com\n",
    );
    await handler()(envelope(org.id, job.id));
    const row = await readJob(job.id);
    expect(row?.status).toBe("PENDING");
  });

  it("acknowledges a job that no longer exists", async () => {
    await expect(handler()(envelope(org.id, randomUUID()))).resolves.toBeUndefined();
  });

  it("rejects a payload that is not an import envelope", async () => {
    const bad = { ...envelope(org.id, randomUUID()), payload: { importId: "nope" } };
    await expect(handler()(bad)).rejects.toBeInstanceOf(PermanentError);
  });

  it("fails permanently when the object was deleted behind the job's back", async () => {
    const job = await seedJob(org.id, owner.id, "gone.csv", "first_name,email\nA,a@x.com\n");
    await admin().storage.from(IMPORT_BUCKET).remove([job.storagePath]);
    await expect(handler()(envelope(org.id, job.id))).rejects.toBeInstanceOf(PermanentError);
    const row = await readJob(job.id);
    expect(row?.status).toBe("FAILED");
    expect(row?.error).toContain("no longer in storage");
  });

  it("keeps memory bounded on a ~9.5 MB file (measured)", async () => {
    const header = "first_name,last_name,email\n";
    const rowTemplate = "Patricia,Longlastname,patricia.longlastname@example.com\n";
    const rows = Math.floor((9_500_000 - header.length) / rowTemplate.length);
    const csv = Buffer.from(header + rowTemplate.repeat(rows), "utf8");
    const job = await seedJob(org.id, owner.id, "large.csv", csv);

    const gc = (globalThis as { gc?: () => void }).gc;
    expect(typeof gc).toBe("function");
    gc?.();
    const before = process.memoryUsage().heapUsed;
    let peak = before;
    const sampler = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().heapUsed);
    }, 25);
    try {
      await handler()(envelope(org.id, job.id));
    } finally {
      clearInterval(sampler);
      gc?.();
    }
    const peakMiB = (peak - before) / (1024 * 1024);
    const retainedMiB = (process.memoryUsage().heapUsed - before) / (1024 * 1024);
    // The measured value is recorded in PROGRESS.md; the bound is deliberately generous to stay
    // deterministic on a shared CI runner while still proving the file is not accumulated.
    process.stderr.write(
      `[crm-041] storage ${String(csv.length)} bytes, ${String(rows)} rows, peak ${peakMiB.toFixed(1)} MiB, retained ${retainedMiB.toFixed(1)} MiB\n`,
    );
    // Peak includes V8's pre-GC heap growth; retained after an explicit GC is the proof that the
    // handler keeps nothing per row. The peak bound is generous (shared CI hosts, GC timing).
    expect(retainedMiB).toBeLessThan(16);
    expect(peakMiB).toBeLessThan(256);

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "PROCESSING",
      total_rows: rows,
      processed_rows: rows,
      failed_rows: 0,
    });
  });

  it("parses a stream larger than the bucket limit with the same bounded memory", async () => {
    const header = "first_name,email\n";
    const rowTemplate = "Patricia,patricia.longlastname@example.com\n";
    const targetBytes = 20 * 1024 * 1024;
    const rows = Math.floor((targetBytes - header.length) / rowTemplate.length);

    function* source(): Generator<Buffer> {
      yield Buffer.from(header, "utf8");
      // Yield in chunks so the generator itself does not hold the whole file.
      const chunkRows = 1000;
      for (let produced = 0; produced < rows; produced += chunkRows) {
        const count = Math.min(chunkRows, rows - produced);
        yield Buffer.from(rowTemplate.repeat(count), "utf8");
      }
    }

    const before = process.memoryUsage().heapUsed;
    let peak = before;
    const sampler = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().heapUsed);
    }, 25);
    let count = 0;
    try {
      for await (const row of parseContactCsv(Readable.from(source()))) {
        count = row.index;
      }
    } finally {
      clearInterval(sampler);
    }
    const deltaMiB = (peak - before) / (1024 * 1024);
    process.stderr.write(
      `[crm-041] synthetic ${String(targetBytes)} bytes, ${String(count)} rows, heap delta ${deltaMiB.toFixed(1)} MiB\n`,
    );
    expect(count).toBe(rows);
    expect(deltaMiB).toBeLessThan(64);
  });
});
