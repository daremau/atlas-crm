import type { z } from "zod";
import { ConfigError } from "./errors.js";
import type { ConfigIssue } from "./errors.js";

export type EnvSource = Readonly<Record<string, string | undefined>>;

/** Blank values (`FOO=` in a file or the shell) count as unset, so defaults and "required" apply. */
function normalize(env: EnvSource): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && value.trim() !== "") {
      result[name] = value;
    }
  }
  return result;
}

/**
 * Validates `env` against a Zod schema keyed by environment variable name.
 * On failure throws a `ConfigError` that reports every problem, using only the variable name
 * and Zod's message. Zod's messages describe the expectation, not the received value.
 */
export function parseEnv<S extends z.ZodType>(
  schema: S,
  env: EnvSource,
  label?: string,
): z.output<S> {
  const input = normalize(env);
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }

  const issues: ConfigIssue[] = [];
  const seen = new Set<string>();
  for (const issue of result.error.issues) {
    const name = typeof issue.path[0] === "string" ? issue.path[0] : "(environment)";
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    issues.push({
      name,
      reason: name in input ? issue.message : "is required but not set",
    });
  }
  throw new ConfigError(issues, label);
}
