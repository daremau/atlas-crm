import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const forbidden = "dangerouslySetInnerHTML";
const self = resolve(import.meta.filename);

function walk(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((entry) => walk(join(path, entry)));
}

/**
 * XSS structural guarantee (CRM-060, D-101): user content is only ever rendered through React's
 * escaping. Any future `dangerouslySetInnerHTML` must come with sanitization and an update here.
 */
describe("web app HTML injection", () => {
  it("never uses dangerouslySetInnerHTML", () => {
    const files = [
      ...["app", "lib", "features", "components"].flatMap((dir) => walk(join(root, dir))),
      join(root, "proxy.ts"),
    ].filter((file) => file !== self && /\.(ts|tsx)$/.test(file));

    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter((file) => readFileSync(file, "utf8").includes(forbidden));
    expect(offenders).toEqual([]);
  });
});
