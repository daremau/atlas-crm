import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ImportJobRepository } from "../src/imports/job-repository.js";
import { makeImportContactsHandler } from "../src/imports/handler.js";
import type { ImportJobStore } from "../src/imports/handler.js";
import { parseContactCsv } from "../src/imports/csv.js";
import { validateContactRow } from "../src/imports/validation.js";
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
      "status, total_rows, processed_rows, failed_rows, successful_rows, reject_path, error, started_at, completed_at",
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
      status: "COMPLETED",
      total_rows: 2,
      processed_rows: 2,
      failed_rows: 0,
      successful_rows: 2,
      error: null,
    });
    expect(row?.started_at).not.toBeNull();
    expect(row?.completed_at).not.toBeNull();

    const persisted = await admin()
      .from("contacts")
      .select("email, version")
      .eq("organization_id", org.id)
      .in("email", ["ada@example.com", "grace@example.com"]);
    expect(persisted.error).toBeNull();
    expect(persisted.data).toHaveLength(2);
  });

  it("counts invalid rows as rejects but keeps the job processing", async () => {
    const csv = [
      "first_name,last_name,email",
      "Mia,Mixer,mixed@example.com",
      ",,nobody@example.com",
      "Grace,Hopper,not-an-email",
    ].join("\n");
    const job = await seedJob(org.id, owner.id, "mixed.csv", csv);

    await handler()(envelope(org.id, job.id));

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "COMPLETED",
      total_rows: 3,
      processed_rows: 3,
      failed_rows: 2,
      successful_rows: 1,
      error: null,
    });
  });

  it("rejects existing and in-file duplicate emails, but not archived contacts", async () => {
    const seeded = await admin()
      .from("contacts")
      .insert([
        { organization_id: org.id, first_name: "Existing", email: "existing@example.com" },
        {
          organization_id: org.id,
          first_name: "Archived",
          email: "archived@example.com",
          archived_at: new Date().toISOString(),
        },
      ]);
    expect(seeded.error).toBeNull();

    const csv = [
      "first_name,last_name,email",
      "Existing,Contact,existing@example.com",
      "Archived,Contact,archived@example.com",
      "First,Dup,file-dupe@example.com",
      "Second,Dup,FILE-DUPE@example.com",
      "New,Contact,new@example.com",
      ",,bad@example.com",
    ].join("\n");
    const job = await seedJob(org.id, owner.id, "duplicates.csv", csv);

    await handler()(envelope(org.id, job.id));

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "COMPLETED",
      total_rows: 6,
      processed_rows: 6,
      failed_rows: 3,
      successful_rows: 3,
      error: null,
    });
    const persisted = await admin()
      .from("contacts")
      .select("email")
      .eq("organization_id", org.id)
      .in("email", [
        "existing@example.com",
        "archived@example.com",
        "file-dupe@example.com",
        "new@example.com",
      ])
      .is("archived_at", null);
    expect(persisted.error).toBeNull();
    expect(persisted.data).toHaveLength(4);
    expect(persisted.data?.filter((c) => c.email === "file-dupe@example.com")).toHaveLength(1);
  });

  it("persists accepted rows with company resolution, and a retried batch is a no-op", async () => {
    const existing = await admin()
      .from("companies")
      .insert({ organization_id: org.id, name: "Existing Import Co" });
    expect(existing.error).toBeNull();

    const csv = [
      "first_name,last_name,email,phone,job_title,company_name",
      "Ada,Lovelace,ada2@example.com,+1 (555) 010-0100,Engineer,Acme Import",
      "Grace,Hopper,grace2@example.com,,Admiral,ACME IMPORT",
      "Alan,Turing,alan2@example.com,,,Existing Import Co",
    ].join("\n");
    const job = await seedJob(org.id, owner.id, "persist.csv", csv);

    await handler()(envelope(org.id, job.id));

    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "COMPLETED",
      total_rows: 3,
      processed_rows: 3,
      failed_rows: 0,
      successful_rows: 3,
    });
    const emails = ["ada2@example.com", "grace2@example.com", "alan2@example.com"];
    const contacts = await admin()
      .from("contacts")
      .select("email, phone, company_id")
      .eq("organization_id", org.id)
      .in("email", emails);
    expect(contacts.error).toBeNull();
    expect(contacts.data).toHaveLength(3);
    const ada = contacts.data?.find((contact) => contact.email === "ada2@example.com");
    expect(ada?.phone).toBe("+15550100100");
    const alan = contacts.data?.find((contact) => contact.email === "alan2@example.com");
    expect(alan?.company_id).not.toBeNull();
    const acme = await admin()
      .from("companies")
      .select("id")
      .eq("organization_id", org.id)
      .is("archived_at", null)
      .ilike("name", "acme import");
    expect(acme.data).toHaveLength(1);

    // A retried batch must not duplicate contacts or inflate successful_rows.
    const retry = await admin().rpc("insert_import_contacts", {
      p_org_id: org.id,
      p_import_id: job.id,
      p_rows: [
        {
          first_name: "Ada",
          last_name: "Lovelace",
          email: "ada2@example.com",
          phone: "+15550100100",
          job_title: "Engineer",
          company_name: "Acme Import",
        },
        {
          first_name: "Grace",
          last_name: "Hopper",
          email: "grace2@example.com",
          phone: null,
          job_title: "Admiral",
          company_name: "ACME IMPORT",
        },
        {
          first_name: "Alan",
          last_name: "Turing",
          email: "alan2@example.com",
          phone: null,
          job_title: null,
          company_name: "Existing Import Co",
        },
      ],
    });
    expect(retry.error).toBeNull();
    expect(retry.data?.[0]).toEqual({ inserted: 0, skipped: 3 });
    const after = await admin()
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .in("email", emails);
    expect(after.count).toBe(3);
    expect((await readJob(job.id))?.successful_rows).toBe(3);
  });

  it("exposes progress while the import is still running", async () => {
    const lines = Array.from(
      { length: 1200 },
      (_, i) => `Name${String(i)},Last${String(i)},progress${String(i)}@example.com`,
    );
    const csv = `first_name,last_name,email\n${lines.join("\n")}\n`;
    const job = await seedJob(org.id, owner.id, "progress.csv", csv);

    const real = new ImportJobRepository(admin());
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let batchCalls = 0;
    const state = { gated: false };
    const store: ImportJobStore = {
      find: (organizationId, importId) => real.find(organizationId, importId),
      markProcessing: (organizationId, importId) => real.markProcessing(organizationId, importId),
      updateProgress: (organizationId, importId, progress) =>
        real.updateProgress(organizationId, importId, progress),
      markCompleted: (organizationId, importId, progress) =>
        real.markCompleted(organizationId, importId, progress),
      findExistingEmails: (organizationId, emails) =>
        real.findExistingEmails(organizationId, emails),
      markFailed: (organizationId, importId, message) =>
        real.markFailed(organizationId, importId, message),
      uploadRejectReport: (organizationId, importId, body) =>
        real.uploadRejectReport(organizationId, importId, body),
      removeRejectReport: (organizationId, importId) =>
        real.removeRejectReport(organizationId, importId),
      insertBatch: async (organizationId, importId, rows) => {
        batchCalls += 1;
        if (batchCalls === 2) {
          state.gated = true;
          await gate;
        }
        return real.insertBatch(organizationId, importId, rows);
      },
    };
    const running = makeImportContactsHandler(
      store,
      (storagePath) => openImportCsv(admin(), storagePath),
      logger,
    )(envelope(org.id, job.id));

    try {
      const deadline = Date.now() + 10_000;
      let row = await readJob(job.id);
      while ((row?.processed_rows ?? 0) < 500 || !state.gated) {
        if (Date.now() > deadline) throw new Error("timed out waiting for import progress");
        await new Promise((resolve) => setTimeout(resolve, 25));
        row = await readJob(job.id);
      }
      // The API's GET /imports/:id reads exactly this row.
      expect(row).toMatchObject({
        status: "PROCESSING",
        processed_rows: 500,
        successful_rows: 500,
        failed_rows: 0,
      });
      expect(row?.completed_at).toBeNull();
    } finally {
      release();
    }
    await running;

    const done = await readJob(job.id);
    expect(done).toMatchObject({
      status: "COMPLETED",
      total_rows: 1200,
      processed_rows: 1200,
      successful_rows: 1200,
      failed_rows: 0,
    });
    expect(done?.completed_at).not.toBeNull();
  });

  it("writes rejected-rows.csv with reasons and formula escaping, then completes", async () => {
    const seeded = await admin()
      .from("contacts")
      .insert({ organization_id: org.id, first_name: "Dup", email: "report-dup@example.com" });
    expect(seeded.error).toBeNull();

    const csv = [
      "first_name,last_name,email,company_name",
      "Ada,Lovelace,report-ada@example.com,",
      '"=HYPERLINK(""x"")",Bad,,',
      "Bad,Row,not-an-email,",
      "Dup,Row,report-dup@example.com,",
    ].join("\n");
    const job = await seedJob(org.id, owner.id, "rejects.csv", csv);

    await handler()(envelope(org.id, job.id));

    const expectedPath = `${org.id}/imports/${job.id}/rejected-rows.csv`;
    const row = await readJob(job.id);
    expect(row).toMatchObject({
      status: "COMPLETED",
      total_rows: 4,
      processed_rows: 4,
      failed_rows: 3,
      successful_rows: 1,
      reject_path: expectedPath,
      error: null,
    });
    uploaded.push(expectedPath);

    const report = await admin().storage.from(IMPORT_BUCKET).download(expectedPath);
    expect(report.error).toBeNull();
    const text = await report.data?.text();
    expect(text?.startsWith("row,reason,first_name,last_name")).toBe(true);
    expect(text).toContain("'=HYPERLINK");
    expect(text).toContain("Enter an email address");
    expect(text).toContain("Enter a valid email address");
    expect(text).toContain("duplicate email");
    expect(text?.split("\n").filter((line) => line !== "")).toHaveLength(4);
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

  it("keeps memory bounded on a ~9 MB file of unique rows (measured)", async () => {
    const header = "first_name,last_name,email\n";
    const chunks: string[] = [];
    let bytes = header.length;
    let rows = 0;
    while (bytes < 9_000_000) {
      const lines: string[] = [];
      for (let i = 0; i < 1000; i += 1) {
        const line = `Patricia${String(rows)},Longlastname,patricia${String(rows)}.longlastname@example.com\n`;
        lines.push(line);
        bytes += Buffer.byteLength(line, "utf8");
        rows += 1;
      }
      chunks.push(lines.join(""));
    }
    const csv = Buffer.from(header + chunks.join(""), "utf8");
    chunks.length = 0;
    const job = await seedJob(org.id, owner.id, "large.csv", csv);

    const gc = (globalThis as { gc?: () => void }).gc;
    expect(typeof gc).toBe("function");
    gc?.();
    const before = process.memoryUsage().heapUsed;
    let peak = before;
    let count = 0;
    const sampler = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().heapUsed);
    }, 25);
    try {
      // Parse + validate the real Storage stream without persisting 136k contacts; persistence is
      // covered by the small handler tests.
      const stream = await openImportCsv(admin(), job.storagePath);
      for await (const record of parseContactCsv(stream)) {
        validateContactRow(record);
        count = record.index;
      }
    } finally {
      clearInterval(sampler);
      gc?.();
    }
    const peakMiB = (peak - before) / (1024 * 1024);
    const retainedMiB = (process.memoryUsage().heapUsed - before) / (1024 * 1024);
    // The measured value is recorded in PROGRESS.md; the bound is deliberately generous to stay
    // deterministic on a shared CI runner while still proving the file is not accumulated.
    process.stderr.write(
      `[imports] storage ${String(csv.length)} bytes, ${String(count)} rows, peak ${peakMiB.toFixed(1)} MiB, retained ${retainedMiB.toFixed(1)} MiB\n`,
    );
    // Peak includes V8's pre-GC heap growth; retained after an explicit GC is the proof that the
    // handler keeps nothing per row. The peak bound is generous (shared CI hosts, GC timing).
    expect(retainedMiB).toBeLessThan(16);
    expect(peakMiB).toBeLessThan(256);
    expect(count).toBe(rows);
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
      `[imports] synthetic ${String(targetBytes)} bytes, ${String(count)} rows, heap delta ${deltaMiB.toFixed(1)} MiB\n`,
    );
    expect(count).toBe(rows);
    expect(deltaMiB).toBeLessThan(64);
  });
});
