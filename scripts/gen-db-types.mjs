#!/usr/bin/env node
// Regenerates packages/database-types/src/database.ts from the running local database.
//
//   pnpm infra:start && pnpm db:types
//
// Output is formatted with Prettier so regeneration is diff-stable. The file is only replaced
// when generation succeeds, so a failed run never leaves a truncated file behind.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "packages/database-types/src/database.ts");

let generated;
try {
  generated = execFileSync(
    "pnpm",
    ["exec", "supabase", "gen", "types", "typescript", "--local", "--schema", "public"],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
} catch {
  process.stderr.write(
    "db:types: generation failed. Is the local database running (pnpm db:start)?\n",
  );
  process.exit(1);
}

const header =
  "// GENERATED FILE. Do not edit by hand. Regenerate with `pnpm db:types` after every schema change.\n";
writeFileSync(target, header + generated);
execFileSync("pnpm", ["exec", "prettier", "--write", target], { cwd: root, stdio: "ignore" });
process.stdout.write("db:types: wrote packages/database-types/src/database.ts\n");
