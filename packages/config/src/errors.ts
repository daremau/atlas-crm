/** One invalid or missing environment variable. Carries the name and a reason, never the value. */
export interface ConfigIssue {
  readonly name: string;
  readonly reason: string;
}

/**
 * Thrown when environment configuration is missing or invalid. It lists every offending
 * variable by name and reason only: values may be secrets and must never reach logs.
 */
export class ConfigError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[], label = "environment") {
    const lines = issues.map((issue) => `  - ${issue.name}: ${issue.reason}`);
    super(`Invalid ${label} configuration:\n${lines.join("\n")}`);
    this.name = "ConfigError";
    this.issues = issues;
  }
}
