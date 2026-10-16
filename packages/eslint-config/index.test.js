import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { noRoleComparisons } from "./index.js";

const linter = new Linter();
const lint = (code) =>
  linter.verify(code, [
    { files: ["**/*.js"], rules: { "no-restricted-syntax": ["error", ...noRoleComparisons] } },
  ]);

describe("no role comparisons rule", () => {
  it.each([
    'role === "OWNER"',
    'role !== "ADMIN"',
    '"MANAGER" == role',
    'role != "SALES_REP"',
    'switch (role) { case "OWNER": break; }',
  ])("flags %s", (code) => {
    const messages = lint(code);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain("Compare capabilities, not roles");
  });

  it.each(['role === "VIEWER"', "role === other", 'const x = "OWNER"', 'label("ADMIN")'])(
    "allows %s",
    (code) => {
      expect(lint(code)).toHaveLength(0);
    },
  );
});
