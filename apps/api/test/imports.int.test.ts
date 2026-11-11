import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BullMQJobQueue } from "@atlas/queue";
import type { JobConsumer } from "@atlas/queue";
import {
  IMPORT_MAX_FILE_BYTES,
  importJobPageSchema,
  importJobSchema,
  importRejectReportSchema,
} from "@atlas/contracts";
import type { JobEnvelope } from "@atlas/contracts";
import { cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IMPORT_BUCKET } from "../src/imports/imports.repository.js";
import { httpServer } from "./support/test-app.js";

// CRM-040: the real HTTP endpoint, real Supabase (PostgREST + Storage) and a real Redis consumer.
// The consumer is the assertion for "job enqueued with the full envelope"; the object and the row
// are checked behind the API's back with the service role (setup/assertions only, D-041).
loadEnvFileIfPresent();
const config = loadApiConfig();
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";
const CSV = "first_name,last_name,email\nAda,Lovelace,ada@example.com\n";

let app: NestExpressApplication;
let owner: TestUser;
let outsider: TestUser;
let orgId: string;
let queue: BullMQJobQueue;
let consumer: JobConsumer;
const received: JobEnvelope[] = [];
const uploadedPaths: string[] = [];

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const base = () => `/api/v1/organizations/${orgId}/imports`;

async function waitForEnvelope(jobId: string): Promise<JobEnvelope> {
  // The `imports` queue can hold jobs published by earlier runs (the e2e uploads do not start a
  // worker), so wait for this import's envelope instead of whatever arrives first.
  const deadline = Date.now() + 10_000;
  for (;;) {
    const match = received.find((envelope) => envelope.jobId === jobId);
    if (match !== undefined) return match;
    if (Date.now() > deadline) throw new Error("timed out waiting for an import job");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function adminCount(): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("import_jobs")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return count ?? 0;
}

async function upload(user: TestUser, filename = "contacts.csv", contentType = "text/csv") {
  return api()
    .post(base())
    .set(bearer(user))
    .set("X-Request-ID", "req_import_test")
    .attach("file", Buffer.from(CSV, "utf8"), { filename, contentType });
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();

  queue = new BullMQJobQueue({ redisUrl: REDIS_URL });
  consumer = await queue.consume("imports", (envelope) => {
    received.push(envelope);
    return Promise.resolve();
  });

  [owner, outsider] = await Promise.all([
    createTestUser({ displayName: "Import Owner" }),
    createTestUser({ displayName: "Import Outsider" }),
  ]);
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Import Org", slug: `imp-${randomUUID().slice(0, 12)}` });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  orgId = (created.body as { id: string }).id;
});

afterAll(async () => {
  await consumer.close();
  await queue.close();
  if (uploadedPaths.length > 0) {
    await getAdminClient().storage.from(IMPORT_BUCKET).remove(uploadedPaths);
  }
  await app.close();
  await cleanupTestUsers();
});

describe("POST /organizations/:orgId/imports", () => {
  it("records the job, stores the CSV and enqueues the full envelope", async () => {
    const res = await upload(owner);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const job = importJobSchema.parse(res.body);
    expect(job).toMatchObject({
      organizationId: orgId,
      createdBy: owner.id,
      filename: "contacts.csv",
      status: "PENDING",
      processedRows: 0,
      successfulRows: 0,
      failedRows: 0,
      error: null,
    });
    expect(job).not.toHaveProperty("storagePath");

    const storagePath = `${orgId}/imports/${job.id}/source.csv`;
    uploadedPaths.push(storagePath);
    const { data: row, error } = await getAdminClient()
      .from("import_jobs")
      .select("storage_path, status, created_by")
      .eq("id", job.id)
      .single();
    expect(error).toBeNull();
    expect(row).toEqual({ storage_path: storagePath, status: "PENDING", created_by: owner.id });

    const object = await getAdminClient().storage.from(IMPORT_BUCKET).download(storagePath);
    expect(object.error).toBeNull();
    expect(await object.data?.text()).toBe(CSV);

    const envelope = await waitForEnvelope(job.id);
    expect(envelope).toMatchObject({
      jobId: job.id,
      requestId: "req_import_test",
      organizationId: orgId,
      type: "import.contacts",
      payload: { importId: job.id },
    });
    expect(typeof envelope.createdAt).toBe("string");
  });

  it("rejects a file over 10 MiB before it reaches storage or the database", async () => {
    const before = await adminCount();
    const res = await api()
      .post(base())
      .set(bearer(owner))
      .attach("file", Buffer.alloc(IMPORT_MAX_FILE_BYTES + 1, 0x61), {
        filename: "huge.csv",
        contentType: "text/csv",
      });
    expect(res.status).toBe(413);
    expect((res.body as { code: string }).code).toBe("PAYLOAD_TOO_LARGE");
    expect(await adminCount()).toBe(before);
  });

  it("rejects a non-CSV MIME type before creating a record", async () => {
    const before = await adminCount();
    const res = await upload(owner, "payload.csv", "application/x-msdownload");
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe("IMPORT_FILE_INVALID");
    expect(await adminCount()).toBe(before);
  });

  it("rejects non-UTF8 bytes before creating a record", async () => {
    const before = await adminCount();
    const buffer = Buffer.concat([
      Buffer.from("first_name,email\nAda,", "utf8"),
      Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
    ]);
    const res = await api()
      .post(base())
      .set(bearer(owner))
      .set("X-Request-ID", "req_import_test")
      .attach("file", buffer, { filename: "contacts.csv", contentType: "text/csv" });
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe("IMPORT_FILE_INVALID");
    expect(await adminCount()).toBe(before);
  });

  it("rejects a non-CSV extension", async () => {
    const res = await upload(owner, "contacts.txt", "text/csv");
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe("IMPORT_FILE_INVALID");
  });

  it("requires a file", async () => {
    const res = await api().post(base()).set(bearer(owner)).send({});
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe("IMPORT_FILE_INVALID");
  });

  it("answers 404 for an outsider (the organization is not confirmed)", async () => {
    const res = await upload(outsider);
    expect(res.status).toBe(404);
    expect((res.body as { code: string }).code).toBe("NOT_FOUND");
  });

  it("neutralizes a hostile filename: the object lands at the generated path", async () => {
    // `sanitizeImportFilename` keeps the last segment and the storage path is generated from
    // the job id, so traversal is impossible by construction — this proves it end to end.
    const res = await upload(owner, "../../../evil.csv");
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const job = importJobSchema.parse(res.body);
    expect(job.filename).toBe("evil.csv");

    const storagePath = `${orgId}/imports/${job.id}/source.csv`;
    const object = await getAdminClient().storage.from(IMPORT_BUCKET).download(storagePath);
    expect(object.error).toBeNull();
    expect(await object.data?.text()).toBe(CSV);

    const stray = await getAdminClient()
      .storage.from(IMPORT_BUCKET)
      .list(`${orgId}/imports`, { search: "evil" });
    expect(stray.error).toBeNull();
    expect(stray.data).toEqual([]);

    // Remove this test's job and object so later listing tests keep exact expectations.
    await getAdminClient().storage.from(IMPORT_BUCKET).remove([storagePath]);
    await getAdminClient().from("import_jobs").delete().eq("id", job.id);
  });
});

describe("GET /organizations/:orgId/imports", () => {
  it("lists jobs newest first with keyset pagination", async () => {
    const second = await upload(owner, "second.csv");
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const secondJob = importJobSchema.parse(second.body);
    uploadedPaths.push(`${orgId}/imports/${secondJob.id}/source.csv`);

    const page = await api().get(base()).query({ limit: 1 }).set(bearer(owner));
    expect(page.status).toBe(200);
    const parsed = importJobPageSchema.parse(page.body);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.filename).toBe("second.csv");
    expect(parsed.nextCursor).not.toBeNull();

    const next = await api()
      .get(base())
      .query({ limit: 1, cursor: parsed.nextCursor ?? "" })
      .set(bearer(owner));
    expect(next.status).toBe(200);
    expect(importJobPageSchema.parse(next.body).items[0]?.filename).toBe("contacts.csv");
  });

  it("returns one job and 404s for an unknown id", async () => {
    const list = await api().get(base()).set(bearer(owner));
    const first = importJobPageSchema.parse(list.body).items[0];
    expect(first).toBeDefined();
    const one = await api()
      .get(`${base()}/${first?.id ?? ""}`)
      .set(bearer(owner));
    expect(one.status).toBe(200);
    expect(importJobSchema.parse(one.body).id).toBe(first?.id);

    const missing = await api().get(`${base()}/${randomUUID()}`).set(bearer(owner));
    expect(missing.status).toBe(404);
  });

  it("serves rejected-rows.csv through a signed URL to members only", async () => {
    const created = await getAdminClient()
      .from("import_jobs")
      .insert({ organization_id: orgId, created_by: owner.id, filename: "report.csv" })
      .select("id")
      .single();
    expect(created.error).toBeNull();
    const importId = created.data?.id ?? "";
    const rejectPath = `${orgId}/imports/${importId}/rejected-rows.csv`;
    const upload = await getAdminClient()
      .storage.from(IMPORT_BUCKET)
      .upload(rejectPath, "row,reason\n2,duplicate email\n", { contentType: "text/csv" });
    expect(upload.error).toBeNull();
    uploadedPaths.push(rejectPath);
    const updated = await getAdminClient()
      .from("import_jobs")
      .update({ reject_path: rejectPath, status: "COMPLETED" })
      .eq("id", importId);
    expect(updated.error).toBeNull();

    const res = await api().get(`${base()}/${importId}/reject-report`).set(bearer(owner));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = importRejectReportSchema.parse(res.body);
    const download = await fetch(body.url);
    expect(download.status).toBe(200);
    expect(await download.text()).toContain("duplicate email");

    const outsiderRes = await api()
      .get(`${base()}/${importId}/reject-report`)
      .set(bearer(outsider));
    expect(outsiderRes.status).toBe(404);

    const withoutReport = await getAdminClient()
      .from("import_jobs")
      .insert({ organization_id: orgId, created_by: owner.id, filename: "no-report.csv" })
      .select("id")
      .single();
    const none = await api()
      .get(`${base()}/${withoutReport.data?.id ?? ""}/reject-report`)
      .set(bearer(owner));
    expect(none.status).toBe(404);
    expect((none.body as { code: string }).code).toBe("NOT_FOUND");
  });

  it("does not show or serve another tenant's imports", async () => {
    const list = await api().get(base()).set(bearer(outsider));
    expect(list.status).toBe(404);

    const own = await api().get(`${base()}/${randomUUID()}`).set(bearer(outsider));
    expect(own.status).toBe(404);
  });
});
