import { describe, expect, it } from "vitest";
import { createLogger, REDACT_CENSOR } from "./index.js";

function capture(): { lines: () => string[]; destination: { write: (chunk: string) => void } } {
  const chunks: string[] = [];
  return {
    destination: {
      write: (chunk: string) => {
        chunks.push(chunk);
      },
    },
    lines: () => chunks,
  };
}

const SECRET = "s3cr3t-value-123";
const FIELDS = [
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "access_token",
  "refresh_token",
  "apiKey",
  "secret",
  "serviceRoleKey",
];

describe("createLogger", () => {
  it.each(FIELDS)("redacts %s at top level, nested and deeply nested", (field) => {
    const out = capture();
    const logger = createLogger({ level: "info", destination: out.destination });
    logger.info({ [field]: SECRET }, "top");
    logger.info({ body: { [field]: SECRET } }, "nested");
    logger.info({ ctx: { body: { [field]: SECRET } } }, "deep");
    const text = out.lines().join("");
    expect(text).not.toContain(SECRET);
    expect(text.split(REDACT_CENSOR).length - 1).toBe(3);
  });

  it("redacts request authorization, cookie and response set-cookie headers", () => {
    const out = capture();
    const logger = createLogger({ level: "info", destination: out.destination });
    logger.info(
      {
        req: { headers: { authorization: `Bearer ${SECRET}`, cookie: `sb=${SECRET}` } },
        res: { headers: { "set-cookie": `sb=${SECRET}` } },
      },
      "http",
    );
    expect(out.lines().join("")).not.toContain(SECRET);
  });

  it("keeps non-sensitive fields and honours level and name", () => {
    const out = capture();
    const logger = createLogger({ level: "warn", name: "test", destination: out.destination });
    logger.info({ requestId: "r1" }, "dropped");
    logger.warn({ requestId: "r1" }, "kept");
    expect(out.lines()).toHaveLength(1);
    const line = JSON.parse(out.lines()[0] ?? "{}") as Record<string, unknown>;
    expect(line).toMatchObject({ requestId: "r1", name: "test", msg: "kept" });
  });

  it("builds a pretty logger without a destination (dev only, never in tests)", () => {
    // No writes here: the pretty worker thread starts on use, and this only proves the
    // plumbing (level/name/transport option) constructs. Visual output is verified by eye in
    // dev, not asserted.
    const logger = createLogger({ level: "info", name: "pretty", pretty: true });
    expect(logger.level).toBe("info");
    expect(logger.isLevelEnabled("info")).toBe(true);
  });
});
