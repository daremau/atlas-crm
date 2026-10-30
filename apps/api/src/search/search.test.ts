import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { globalSearchResponseSchema, problemDetailsSchema } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { escapeLikePattern } from "./search.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const BASE = `/api/v1/organizations/${ORG_ID}/search`;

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
  t.search.searchCompanies.mockReset().mockResolvedValue([]);
  t.search.searchContacts.mockReset().mockResolvedValue([]);
  t.search.searchDeals.mockReset().mockResolvedValue([]);
});

describe("escapeLikePattern", () => {
  it("wraps the query in wildcards and escapes backslash, % and _ once", () => {
    expect(escapeLikePattern("acme")).toBe("%acme%");
    expect(escapeLikePattern("100%_\\")).toBe("%100\\%\\_\\\\%");
  });
});

describe("GET /organizations/:orgId/search", () => {
  it("returns the grouped hits and fans the trimmed query out with the default limit", async () => {
    t.search.searchCompanies.mockResolvedValue([
      { id: "11111111-1111-4111-8111-111111111111", name: "Acme", domain: "acme.example" },
    ]);
    t.search.searchContacts.mockResolvedValue([
      {
        id: "22222222-2222-4222-8222-222222222222",
        fullName: "Alice Acme",
        email: "alice@acme.example",
      },
    ]);
    const res = await api().get(BASE).set(auth()).query({ q: "  acme  " });
    expect(res.status).toBe(200);
    expect(globalSearchResponseSchema.parse(res.body)).toEqual({
      companies: [
        { id: "11111111-1111-4111-8111-111111111111", name: "Acme", domain: "acme.example" },
      ],
      contacts: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          fullName: "Alice Acme",
          email: "alice@acme.example",
        },
      ],
      deals: [],
    });
    for (const mock of [t.search.searchCompanies, t.search.searchContacts, t.search.searchDeals]) {
      expect(mock).toHaveBeenCalledOnce();
      expect(mock.mock.calls[0]?.[1]).toBe(ORG_ID);
      expect(mock.mock.calls[0]?.[2]).toBe("%acme%");
      expect(mock.mock.calls[0]?.[3]).toBe(5);
    }
  });

  it("honours an explicit per-group limit", async () => {
    const res = await api().get(BASE).set(auth()).query({ q: "ac", limit: "2" });
    expect(res.status).toBe(200);
    expect(t.search.searchDeals.mock.calls[0]?.[3]).toBe(2);
  });

  it("answers 400 when the query is blank, over-long, or the limit is out of range", async () => {
    for (const query of [{ q: "   " }, { q: "x".repeat(101) }, { q: "ac", limit: "11" }]) {
      const res = await api().get(BASE).set(auth()).query(query);
      expect(res.status, JSON.stringify(query)).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
    expect(t.search.searchCompanies).not.toHaveBeenCalled();
  });
});
