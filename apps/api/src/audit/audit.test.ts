import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { auditPageSchema, problemDetailsSchema } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import type { AuditRecord } from "./audit.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const BASE = `/api/v1/organizations/${ORG_ID}/audit-events`;

function record(n: number): AuditRecord {
  const stamp = `2026-10-30T01:00:0${String(n)}.123456+00:00`;
  return {
    event: {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      organizationId: ORG_ID,
      actorId: null,
      entityType: "company",
      entityId: `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`,
      action: "company.created",
      beforeData: null,
      afterData: { name: `Company ${String(n)}` },
      metadata: null,
      createdAt: new Date(stamp).toISOString(),
    },
    createdAtRaw: stamp,
  };
}

let t: TestApp;
let token: string;
const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));

beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.membership.findRole.mockReset().mockResolvedValue("OWNER");
  t.audit.list.mockReset().mockResolvedValue([record(1), record(2)]);
});

describe("GET /organizations/:orgId/audit-events", () => {
  it("returns the page and mints a cursor when more rows exist", async () => {
    const res = await api().get(BASE).set(auth()).query({ limit: "1" });
    expect(res.status).toBe(200);
    const page = auditPageSchema.parse(res.body);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.action).toBe("company.created");
    expect(page.nextCursor).not.toBeNull();
  });

  it("returns no cursor on the last page", async () => {
    const res = await api().get(BASE).set(auth());
    expect(res.status).toBe(200);
    expect(auditPageSchema.parse(res.body).nextCursor).toBeNull();
  });

  it("passes filters through to the repository", async () => {
    const res = await api()
      .get(BASE)
      .set(auth())
      .query({ entityType: "deal", action: "deal.created", limit: "5" });
    expect(res.status).toBe(200);
    expect(t.audit.list).toHaveBeenCalledOnce();
    const query = t.audit.list.mock.calls[0]?.[3];
    expect(query).toMatchObject({ entityType: "deal", action: "deal.created", limit: 5 });
  });

  it("answers 400 for a bad cursor or filter", async () => {
    for (const query of [{ cursor: "xyz" }, { entityType: "spaceship" }, { limit: "101" }]) {
      const res = await api().get(BASE).set(auth()).query(query);
      expect(res.status, JSON.stringify(query)).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
    expect(t.audit.list).not.toHaveBeenCalled();
  });
});
