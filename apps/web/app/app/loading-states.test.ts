import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Loading fallbacks are Server Components (`jsx: preserve`), which the unit-test
// transform cannot parse — so this pins the consistency contract at source level:
// every screen's fallback announces busy, names what is loading for screen readers,
// and shows skeleton blocks (CRM-081). A plain "Loading…" line (or a hand-rolled
// pulse div without the announcement) fails this test. Files are discovered, so a
// new route cannot silently skip the contract.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function findLoading(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === "api") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...findLoading(full));
    else if (entry === "loading.tsx") out.push(full);
  }
  return out.sort();
}

function count(source: string, pattern: RegExp): number {
  return source.match(pattern)?.length ?? 0;
}

describe("loading fallbacks (CRM-081): one consistency contract", () => {
  const files = findLoading(join(root, "app"));
  it("covers every loading boundary under app/", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const name = relative(join(root, "app"), file);
    it(`${name} announces busy, names what is loading, and shows skeleton blocks`, () => {
      const source = readFileSync(file, "utf8");
      expect(source, `${name}: main[aria-busy]`).toContain('aria-busy="true"');
      const statuses = source.match(/<p role="status"[^>]*>([^<]*)</g) ?? [];
      expect(statuses, `${name}: exactly one sr-only status`).toHaveLength(1);
      expect(statuses[0]?.replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
      expect(count(source, /<Skeleton/g), `${name}: skeleton blocks`).toBeGreaterThanOrEqual(2);
    });
  }
});
