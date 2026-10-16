import "reflect-metadata";
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { IS_PUBLIC_KEY } from "../../src/auth/public.decorator.js";
import { REQUIRED_CAPABILITY_KEY } from "../../src/organizations/membership/require-capability.decorator.js";

export interface DiscoveredRoute {
  /** `GET /organizations/:orgId/members` (controller path joined with the handler path). */
  label: string;
  method: string;
  /** Nest-style path with `:param` segments, without the global `/api/v1` prefix. */
  path: string;
  hasOrgId: boolean;
  guards: unknown[];
  capability: unknown;
  isPublic: boolean;
}

const METHOD_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(RequestMethod)
    .filter(([, value]) => typeof value === "number")
    .map(([name, value]) => [value as number, name]),
);

function joinPath(...parts: string[]): string {
  return (
    "/" +
    parts
      .flatMap((part) => part.split("/"))
      .filter((part) => part !== "")
      .join("/")
  );
}

/**
 * Every HTTP handler of the running app, read from Nest's own metadata. Shared by the route audit
 * (guards and capabilities) and the OpenAPI drift test (method + path), so both look at the same
 * truth and neither can silently miss a controller.
 */
export function discoverRoutes(app: INestApplication): DiscoveredRoute[] {
  const discovery = new DiscoveryService(app.get(ModulesContainer));
  const scanner = new MetadataScanner();
  const reflector = app.get(Reflector);
  const routes: DiscoveredRoute[] = [];

  for (const wrapper of discovery.getControllers()) {
    const instance: unknown = wrapper.instance;
    const metatype: unknown = wrapper.metatype;
    if (instance === null || typeof instance !== "object" || typeof metatype !== "function") {
      continue;
    }
    const controllerPath = String(
      (Reflect.getMetadata(PATH_METADATA, metatype) as string | string[] | undefined) ?? "",
    );
    const classGuards =
      (Reflect.getMetadata(GUARDS_METADATA, metatype) as unknown[] | undefined) ?? [];
    for (const name of scanner.getAllMethodNames(Object.getPrototypeOf(instance) as object)) {
      const handler = (instance as Record<string, unknown>)[name];
      if (typeof handler !== "function") continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
      if (method === undefined) continue;
      const path = joinPath(
        controllerPath,
        String(Reflect.getMetadata(PATH_METADATA, handler) ?? ""),
      );
      const handlerGuards =
        (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
      const methodName = METHOD_NAMES[method] ?? String(method);
      routes.push({
        label: `${methodName} ${path}`,
        method: methodName,
        path,
        hasOrgId: path.split("/").includes(":orgId"),
        guards: [...classGuards, ...handlerGuards],
        capability: Reflect.getMetadata(REQUIRED_CAPABILITY_KEY, handler),
        isPublic:
          reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [handler, metatype]) ===
          true,
      });
    }
  }
  return routes.sort((a, b) => a.label.localeCompare(b.label));
}
