import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// D-053: money is a decimal string end to end. No float parsing, no number conversion, no
// arithmetic. This greps the money helpers, the deal contract, the whole API deals module and the
// whole web deals feature (tests included) for the calls that would introduce one.
const here = dirname(fileURLToPath(import.meta.url));
const contracts = join(here, "../../../../packages/contracts/src");
const webDeals = join(here, "../../../web/features/deals");

const FORBIDDEN = [
  /parseFloat/,
  /parseInt/,
  /\bNumber\s*\(/,
  /Number\.parse/,
  /\.toFixed\s*\(/,
  /\bBigInt\s*\(/,
];

function sources(): { file: string; text: string }[] {
  const dealsDir = here;
  const files = [
    join(contracts, "money.ts"),
    join(contracts, "deal.ts"),
    ...readdirSync(dealsDir)
      .filter((name) => name.endsWith(".ts") && name !== "money-guard.test.ts")
      .map((name) => join(dealsDir, name)),
    ...readdirSync(webDeals)
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => join(webDeals, name)),
  ];
  return files.map((file) => ({ file, text: readFileSync(file, "utf8") }));
}

describe("money is never a JS number (D-053)", () => {
  it("scans the files it claims to scan", () => {
    const names = sources().map((source) => source.file.split("/").slice(-2).join("/"));
    expect(names).toEqual(
      expect.arrayContaining([
        "src/money.ts",
        "src/deal.ts",
        "deals/deals.service.ts",
        "deals/deals.repository.ts",
        "deals/deals.controller.ts",
        "deals/money.ts",
        "deals/deal-form.tsx",
        "deals/deals-table.tsx",
      ]),
    );
  });

  it("finds no float parsing or number conversion in those files", () => {
    for (const { file, text } of sources()) {
      for (const pattern of FORBIDDEN) {
        expect(pattern.test(text), `${file} must not match ${String(pattern)}`).toBe(false);
      }
    }
  });
});
