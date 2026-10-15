import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError } from "./errors";
import { requestApi, requestApiNoContent } from "./request";

const schema = z.object({ ok: z.boolean() });

function call(fetchImpl: typeof fetch) {
  return requestApi({
    baseUrl: "http://api.test",
    accessToken: "tok",
    path: "/api/v1/things",
    method: "POST",
    body: { a: 1 },
    schema,
    fetchImpl,
  });
}

function problem(overrides: Record<string, unknown> = {}) {
  return {
    type: "https://atlas.local/problems/organization-slug-taken",
    title: "Organization slug already taken",
    status: 409,
    code: "ORGANIZATION_SLUG_TAKEN",
    requestId: "req_abc",
    ...overrides,
  };
}

describe("requestApi", () => {
  it("sends the bearer token, a request id and the JSON body, and parses the result", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({ ok: true }, { status: 201 })),
    );
    await expect(call(fetchImpl)).resolves.toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url as URL)).toBe("http://api.test/api/v1/things");
    const headers = init?.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer tok");
    expect(headers["X-Request-ID"]).toMatch(/^req_[0-9a-f]{32}$/);
    expect(headers["Content-Type"]).toBe("application/json");
    expect(init?.body).toBe('{"a":1}');
  });

  it("parses Problem Details into a typed ApiError", async () => {
    const body = problem({
      code: "VALIDATION_FAILED",
      status: 400,
      detail: "Bad",
      errors: [{ path: "slug", message: "Too short" }],
    });
    const error = await call(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 400,
          headers: { "content-type": "application/problem+json" },
        }),
      ),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
      detail: "Bad",
      requestId: "req_abc",
      errors: [{ path: "slug", message: "Too short" }],
    });
  });

  it("maps a 409 slug conflict", async () => {
    const error = await call(() =>
      Promise.resolve(new Response(JSON.stringify(problem()), { status: 409 })),
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 409, code: "ORGANIZATION_SLUG_TAKEN" });
  });

  it("turns a non-JSON error page into an ApiError using the request id header", async () => {
    const error = await call(() =>
      Promise.resolve(
        new Response("<html>Bad gateway</html>", {
          status: 502,
          headers: { "x-request-id": "req_proxy" },
        }),
      ),
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: "INTERNAL_ERROR", requestId: "req_proxy" });
  });

  it("turns a network failure into an ApiError", async () => {
    const error = await call(() => Promise.reject(new TypeError("fetch failed"))).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
    expect((error as ApiError).requestId).toMatch(/^req_/);
  });

  it("rejects a success body that does not match the contract", async () => {
    const error = await call(() => Promise.resolve(Response.json({ ok: "yes" }))).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "INTERNAL_ERROR" });
  });
});

describe("requestApiNoContent", () => {
  it("sends DELETE with the bearer token and resolves on 204", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    await expect(
      requestApiNoContent({
        baseUrl: "http://api.test",
        accessToken: "tok",
        path: "/api/v1/things/1",
        method: "DELETE",
        fetchImpl,
      }),
    ).resolves.toBeUndefined();
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    expect(init?.method).toBe("DELETE");
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer tok");
  });

  it("throws an ApiError carrying the Problem Details code", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json(
          problem({
            code: "LAST_OWNER",
            status: 409,
            type: "https://atlas.local/problems/last-owner",
          }),
          { status: 409 },
        ),
      ),
    );
    await expect(
      requestApiNoContent({
        baseUrl: "http://api.test",
        accessToken: "tok",
        path: "/x",
        method: "DELETE",
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: "LAST_OWNER", status: 409, requestId: "req_abc" });
  });
});
