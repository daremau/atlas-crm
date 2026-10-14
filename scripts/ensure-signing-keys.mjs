#!/usr/bin/env node
// Ensures local Supabase signs access tokens with an asymmetric ES256 key (like production),
// so the API can verify them through the JWKS endpoint.
//
//   node scripts/ensure-signing-keys.mjs      (run automatically by `pnpm infra:start`)
//
// The key goes to supabase/signing_keys.json (gitignored, mode 0600). It is never printed.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "supabase", "signing_keys.json");

if (existsSync(target)) {
  process.exit(0);
}

// config.toml already points at the (missing) key file, so the CLI cannot load the project
// config. Run it against an empty scratch workdir instead.
const scratch = mkdtempSync(join(tmpdir(), "atlas-signing-key-"));
mkdirSync(join(scratch, "supabase"));
let stdout;
try {
  // The CLI prints one private JWK to stdout (notices go to stderr).
  stdout = execFileSync(
    "pnpm",
    ["exec", "supabase", "gen", "signing-key", "--algorithm", "ES256", "--workdir", scratch],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
} catch {
  process.stderr.write("ensure-signing-keys: `supabase gen signing-key` failed.\n");
  process.exit(1);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

let key;
try {
  key = JSON.parse(stdout);
} catch {
  process.stderr.write("ensure-signing-keys: the CLI did not return a JSON key.\n");
  process.exit(1);
}
if (key === null || typeof key !== "object" || key.kty !== "EC" || key.alg !== "ES256") {
  process.stderr.write("ensure-signing-keys: unexpected key type returned by the CLI.\n");
  process.exit(1);
}

// The file Supabase reads is a JSON array of private JWKs.
writeFileSync(target, `${JSON.stringify([key], null, 2)}\n`, { mode: 0o600 });
chmodSync(target, 0o600);
process.stdout.write("generated supabase/signing_keys.json (gitignored, not printed)\n");
