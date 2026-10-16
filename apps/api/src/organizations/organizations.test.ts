import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ROLES,
  capabilitiesFor,
  organizationMembershipSchema,
  organizationPageSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Organization } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeNameIdCursor, encodeNameIdCursor } from "../common/pagination/cursor.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";

function org(n: number): Organization {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name: `Org ${String(n)}`,
    slug: `org-${String(n)}`,
    role: "OWNER",
    createdAt: "2026-10-14T12:00:00.000Z",
  };
}

let t: TestApp;
let token: string;
beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.orgs.listForUser.mockReset().mockResolvedValue([]);
  t.orgs.findForUser.mockReset().mockResolvedValue(null);
  t.orgs.create.mockReset();
  t.membership.findRole.mockReset().mockResolvedValue("OWNER");
});

const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));

describe("POST /api/v1/organizations", () => {
  it("creates an organization and returns 201 with the OWNER role", async () => {
    t.orgs.create.mockResolvedValue(org(1));
    const res = await api()
      .post("/api/v1/organizations")
      .set(auth())
      .send({ name: " Org 1 ", slug: "Org-1" });
    expect(res.status).toBe(201);
    expect(organizationSchema.parse(res.body)).toEqual(org(1));
    // Normalized input reaches the repository (client, name, slug).
    expect(t.orgs.create.mock.calls[0]?.slice(1)).toEqual(["Org 1", "org-1"]);
    const log = t.logs.lines().find((line) => line["operation"] === "organization.create");
    expect(log).toMatchObject({
      organizationId: org(1).id,
      userId: TEST_USER_ID,
      level: 30,
    });
    expect(log?.["durationMs"]).toEqual(expect.any(Number));
  });

  it.each([
    ["missing name", { slug: "acme" }],
    ["blank name", { name: "  ", slug: "acme" }],
    ["bad slug", { name: "Acme", slug: "A B" }],
    ["short slug", { name: "Acme", slug: "ab" }],
    ["unknown field", { name: "Acme", slug: "acme", createdBy: TEST_USER_ID }],
    ["role field", { name: "Acme", slug: "acme", role: "OWNER" }],
  ])("rejects %s with 400 and field errors", async (_label, body) => {
    const res = await api().post("/api/v1/organizations").set(auth()).send(body);
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.length).toBeGreaterThan(0);
    expect(t.orgs.create).not.toHaveBeenCalled();
  });

  it("maps an RPC ORGANIZATION_SLUG_TAKEN error to 409", async () => {
    t.orgs.create.mockRejectedValue(new DomainError("ORGANIZATION_SLUG_TAKEN"));
    const res = await api()
      .post("/api/v1/organizations")
      .set(auth())
      .send({ name: "Acme", slug: "acme" });
    expect(res.status).toBe(409);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetailsSchema.parse(res.body).code).toBe("ORGANIZATION_SLUG_TAKEN");
  });

  it("requires authentication", async () => {
    const res = await api().post("/api/v1/organizations").send({ name: "Acme", slug: "acme" });
    expect(res.status).toBe(401);
  });

  it("answers malformed JSON with 400 MALFORMED_REQUEST", async () => {
    const res = await api()
      .post("/api/v1/organizations")
      .set(auth())
      .set("Content-Type", "application/json")
      .send('{"name": "Acme", ');
    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetailsSchema.parse(res.body).code).toBe("MALFORMED_REQUEST");
  });

  it("answers a 200kb body with 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await api()
      .post("/api/v1/organizations")
      .set(auth())
      .send({ name: "x".repeat(200 * 1024), slug: "acme" });
    expect(res.status).toBe(413);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetailsSchema.parse(res.body).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("does not turn other client errors into 500s (unsupported media type)", async () => {
    const res = await api()
      .post("/api/v1/organizations")
      .set(auth())
      .set("Content-Type", "text/plain")
      .send("name=Acme");
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
  });
});

describe("GET /api/v1/organizations", () => {
  it("returns a page and a nextCursor when more rows exist", async () => {
    // limit=2 -> the service asks for 3 rows and trims to 2.
    t.orgs.listForUser.mockResolvedValue([org(1), org(2), org(3)]);
    const res = await api().get("/api/v1/organizations?limit=2").set(auth());
    expect(res.status).toBe(200);
    const page = organizationPageSchema.parse(res.body);
    expect(page.items).toEqual([org(1), org(2)]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeNameIdCursor(page.nextCursor ?? "")).toEqual({ name: "Org 2", id: org(2).id });
    expect(t.orgs.listForUser.mock.calls[0]?.[2]).toBe(3);
  });

  it("returns nextCursor null on the last page and passes the decoded cursor on", async () => {
    t.orgs.listForUser.mockResolvedValue([org(3)]);
    const cursor = encodeNameIdCursor({ name: "Org 2", id: org(2).id });
    const res = await api().get(`/api/v1/organizations?limit=2&cursor=${cursor}`).set(auth());
    expect(res.status).toBe(200);
    expect(organizationPageSchema.parse(res.body)).toEqual({ items: [org(3)], nextCursor: null });
    expect(t.orgs.listForUser.mock.calls[0]?.[3]).toEqual({ name: "Org 2", id: org(2).id });
  });

  it("uses a default limit of 25", async () => {
    await api().get("/api/v1/organizations").set(auth());
    expect(t.orgs.listForUser.mock.calls[0]?.[2]).toBe(26);
  });

  it.each(["0", "101", "abc", "-5"])("rejects limit=%s with 400", async (limit) => {
    const res = await api().get(`/api/v1/organizations?limit=${limit}`).set(auth());
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
  });

  it("rejects a bad cursor with 400", async () => {
    const res = await api().get("/api/v1/organizations?cursor=garbage").set(auth());
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.[0]?.path).toBe("cursor");
    expect(t.orgs.listForUser).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/organizations/:orgId", () => {
  it("returns the organization", async () => {
    t.orgs.findForUser.mockResolvedValue(org(1));
    const res = await api().get(`/api/v1/organizations/${ORG_ID}`).set(auth());
    expect(res.status).toBe(200);
    expect(organizationSchema.parse(res.body)).toEqual(org(1));
    expect(t.orgs.findForUser.mock.calls[0]?.slice(1)).toEqual([TEST_USER_ID, ORG_ID]);
  });

  it("answers 404 when the repository finds nothing (unknown or not a member)", async () => {
    const res = await api().get(`/api/v1/organizations/${ORG_ID}`).set(auth());
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
  });

  it("rejects a non-uuid id with 400", async () => {
    const res = await api().get("/api/v1/organizations/not-a-uuid").set(auth());
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    expect(t.orgs.findForUser).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/organizations/:orgId/me", () => {
  it.each(ROLES)("returns the %s role and exactly its capabilities", async (role) => {
    t.membership.findRole.mockResolvedValue(role);
    const res = await api().get(`/api/v1/organizations/${ORG_ID}/me`).set(auth());
    expect(res.status).toBe(200);
    expect(organizationMembershipSchema.parse(res.body)).toEqual({
      organizationId: ORG_ID,
      role,
      capabilities: [...capabilitiesFor(role)],
    });
  });

  it("answers 404 for a non-member", async () => {
    t.membership.findRole.mockResolvedValue(null);
    const res = await api().get(`/api/v1/organizations/${ORG_ID}/me`).set(auth());
    expect(res.status).toBe(404);
  });
});
