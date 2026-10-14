import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const forbidden = /service[_-]?role|sb_secret_/i;
const self = resolve(import.meta.filename);

function walk(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((entry) => walk(join(path, entry)));
}

describe("web app credentials", () => {
  it("never references service-role or secret keys", () => {
    const files = [
      ...["app", "lib", "features", "components"].flatMap((dir) => walk(join(root, dir))),
      join(root, "proxy.ts"),
    ].filter((file) => file !== self && /\.(ts|tsx|css|json)$/.test(file));

    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter((file) => forbidden.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
