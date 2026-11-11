import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CAPABILITIES } from "@atlas/contracts";
import { createTestApp } from "../../../test/support/test-app.js";
import type { TestApp } from "../../../test/support/test-app.js";
import { discoverRoutes } from "../../../test/support/routes.js";
import type { DiscoveredRoute } from "../../../test/support/routes.js";
import { SERVICE_ENFORCED, renderInventory } from "../../../test/support/inventory.js";

const BEGIN = "<!-- BEGIN GENERATED INVENTORY";
const END = "<!-- END GENERATED INVENTORY -->";
const DOC = join(dirname(fileURLToPath(import.meta.url)), "../../../../../docs/authorization.md");

let t: TestApp;
let routes: DiscoveredRoute[] = [];

beforeAll(async () => {
  t = await createTestApp();
  routes = discoverRoutes(t.app);
});

afterAll(async () => {
  await t.app.close();
});

/** Prettier pads table cells and trims blank lines around HTML comments after generation. */
function normalize(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/[ \t]+/g, " ")
        .replace(/-{3,}/g, "---"),
    )
    .filter((line) => line.length > 0)
    .join("\n");
}

function splitDoc(text: string): { head: string; foot: string } {
  const lines = text.split("\n");
  const beginIdx = lines.findIndex((line) => line.startsWith(BEGIN));
  const endIdx = lines.findIndex((line) => line.includes(END));
  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    throw new Error("docs/authorization.md lacks the generated-inventory markers");
  }
  // Head ends with the BEGIN line, foot starts with the END line: both markers survive regeneration.
  return {
    head: lines.slice(0, beginIdx + 1).join("\n"),
    foot: lines.slice(endIdx).join("\n"),
  };
}

/**
 * Committed endpoint inventory (CRM-055): `docs/authorization.md` carries the route table
 * generated from the running app, so the audit artifact cannot rot. To regenerate after
 * changing routes or capabilities:
 * `UPDATE_AUTHZ_INVENTORY=1 pnpm --filter @atlas/api exec vitest run src/organizations/membership/authz-inventory.test.ts`
 * (then let Prettier format the doc: comparison below is whitespace-insensitive because
 * Prettier pads table cells after generation).
 */
describe("authorization inventory drift", () => {
  it("regenerates the committed inventory table", () => {
    const rendered = renderInventory(routes).join("\n");
    const committed = readFileSync(DOC, "utf8");
    const { head, foot } = splitDoc(committed);
    const expected = `${head}\n${rendered}\n${foot}`;
    if (process.env["UPDATE_AUTHZ_INVENTORY"] === "1") {
      writeFileSync(DOC, expected);
      return;
    }
    expect(normalize(expected), "inventory drift: regenerate with UPDATE_AUTHZ_INVENTORY=1").toBe(
      normalize(committed),
    );
  });

  it("every capability is routed or listed as service-enforced", () => {
    const routed = new Set<string>();
    for (const route of routes) {
      if (!route.hasOrgId || route.capability === undefined) continue;
      for (const capability of Array.isArray(route.capability)
        ? (route.capability as string[])
        : [route.capability as string]) {
        routed.add(capability);
      }
    }
    const listed = new Set(SERVICE_ENFORCED.map((entry) => entry.capability));
    // A capability enforced nowhere is dead config (F-055-1 removed `organization.manage` for
    // exactly this); a routed-but-unlisted one is fine, an unrouted-and-unlisted one fails here.
    expect(
      [...CAPABILITIES].filter((c) => !routed.has(c) && !listed.has(c)),
      "capabilities enforced nowhere",
    ).toEqual([]);
    expect(
      [...listed].filter((c) => routed.has(c)),
      "service-enforced capabilities that gained a route (move them to the route table)",
    ).toEqual([]);
  });
});
