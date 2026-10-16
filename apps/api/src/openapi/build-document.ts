import { z } from "zod";
import { ERROR_CODES } from "@atlas/contracts";
import { COMPONENT_SCHEMAS, ROUTES } from "./registry.js";
import type { ComponentName, RouteDoc } from "./route-doc.js";

type JsonObject = Record<string, unknown>;

const PROBLEM_JSON = "application/problem+json";

const STATUS_DESCRIPTIONS: Record<number, string> = {
  400: "Validation failed or malformed request",
  401: "Authentication required or token invalid",
  403: "The caller's role lacks the required capability",
  404: "Not found (also returned to non-members of the organization)",
  409: "Conflict with the current state (see the Problem Details `code`)",
  410: "Gone (expired)",
  422: "The request is well-formed but cannot be applied",
  500: "Unexpected server error",
};

/** JSON Schema 2020-12 is what OpenAPI 3.1 uses; Zod 4 emits it natively. */
function toJsonSchema(schema: z.ZodType, io: "input" | "output"): JsonObject {
  const json = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io,
    unrepresentable: "any",
  }) as JsonObject;
  // The dialect is declared once, by the document's jsonSchemaDialect.
  delete json["$schema"];
  return json;
}

const ref = (name: ComponentName): JsonObject => ({ $ref: `#/components/schemas/${name}` });

/** `/organizations/{orgId}/members/{userId}` -> ["orgId", "userId"]. */
function pathParamNames(path: string): string[] {
  return [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "");
}

function parameters(route: RouteDoc): JsonObject[] {
  const result: JsonObject[] = pathParamNames(route.path).map((name) => ({
    name,
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  }));
  if (route.query !== undefined) {
    const schema = toJsonSchema(route.query, "input");
    const required = new Set(
      Array.isArray(schema["required"]) ? (schema["required"] as string[]) : [],
    );
    const properties = (schema["properties"] ?? {}) as Record<string, JsonObject>;
    for (const [name, property] of Object.entries(properties)) {
      result.push({ name, in: "query", required: required.has(name), schema: property });
    }
  }
  return result;
}

function errorStatuses(route: RouteDoc): number[] {
  const statuses = new Set<number>([500, ...(route.errors ?? [])]);
  if (
    route.query !== undefined ||
    route.body !== undefined ||
    pathParamNames(route.path).length > 0
  ) {
    statuses.add(400);
  }
  if (route.public !== true) statuses.add(401);
  if (route.capability !== undefined) statuses.add(403);
  if (route.path.includes("{orgId}")) statuses.add(404);
  return [...statuses].sort((a, b) => a - b);
}

function operation(route: RouteDoc): JsonObject {
  const responses: Record<string, JsonObject> = {
    [String(route.success.status)]: {
      description: route.success.description,
      ...(route.success.schema === undefined
        ? {}
        : { content: { "application/json": { schema: ref(route.success.schema) } } }),
    },
  };
  for (const status of errorStatuses(route)) {
    responses[String(status)] = {
      description: STATUS_DESCRIPTIONS[status] ?? "Error",
      content: { [PROBLEM_JSON]: { schema: ref("ProblemDetails") } },
    };
  }
  const params = parameters(route);
  return {
    summary: route.summary,
    tags: [route.tag],
    ...(params.length > 0 ? { parameters: params } : {}),
    ...(route.body === undefined
      ? {}
      : {
          requestBody: {
            required: true,
            content: { "application/json": { schema: toJsonSchema(route.body, "input") } },
          },
        }),
    responses,
    security: route.public === true ? [] : [{ bearerAuth: [] }],
    ...(route.capability === undefined ? {} : { "x-required-capability": route.capability }),
    ...(route.rootServer === true ? { servers: [{ url: "/" }] } : {}),
  };
}

/** Builds the OpenAPI 3.1 document from the registry. Pure and deterministic. */
export function buildOpenApiDocument(routes: readonly RouteDoc[] = ROUTES): JsonObject {
  const paths: Record<string, Record<string, JsonObject>> = {};
  for (const route of routes) {
    (paths[route.path] ??= {})[route.method] = operation(route);
  }
  const schemas = Object.fromEntries(
    Object.entries(COMPONENT_SCHEMAS).map(([name, schema]) => [
      name,
      toJsonSchema(schema, "output"),
    ]),
  );
  return {
    openapi: "3.1.0",
    info: {
      title: "Atlas CRM API",
      version: "1.0.0",
      description:
        "Generated from the @atlas/contracts Zod schemas (D-045). Errors are RFC 9457 Problem Details with a stable `code`. Error codes: " +
        Object.keys(ERROR_CODES).join(", ") +
        ".",
    },
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    servers: [{ url: "/api/v1" }],
    tags: [...new Set(routes.map((route) => route.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      schemas,
    },
  };
}
