import { existsSync } from "node:fs";

/**
 * Loads a dotenv file into `process.env` if it exists, and returns whether it did.
 * Variables already present in the real environment win over the file: Node's
 * `process.loadEnvFile` never overwrites an existing variable (verified by the unit test).
 */
export function loadEnvFileIfPresent(path = ".env"): boolean {
  if (!existsSync(path)) {
    return false;
  }
  process.loadEnvFile(path);
  return true;
}
