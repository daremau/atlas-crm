import eslint from "@eslint/js";
import comments from "@eslint-community/eslint-plugin-eslint-comments";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

const ROLE_LITERAL = "/^(OWNER|ADMIN|MANAGER|SALES_REP)$/";
const ROLE_MESSAGE = "Compare capabilities, not roles (AGENTS.md §9). Use @atlas/contracts authz.";

/** Role-name comparisons are banned outside the capability map (AGENTS.md §9). */
export const noRoleComparisons = [
  {
    selector: `BinaryExpression[operator=/^(===|!==|==|!=)$/]:has(> Literal[value=${ROLE_LITERAL}])`,
    message: ROLE_MESSAGE,
  },
  {
    selector: `SwitchCase > Literal.test[value=${ROLE_LITERAL}]`,
    message: ROLE_MESSAGE,
  },
];

/**
 * Shared flat config for every TypeScript package in the workspace.
 * Consumers re-export it: `export { base as default } from "@atlas/eslint-config";`
 */
export const base = tseslint.config(
  {
    ignores: ["**/dist/**", "**/.next/**", "**/.turbo/**", "**/coverage/**", "**/node_modules/**"],
  },
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: "error",
    },
    plugins: {
      "@eslint-community/eslint-comments": comments,
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": true,
          "ts-ignore": true,
          "ts-nocheck": true,
        },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": "error",
      eqeqeq: "error",
      "@eslint-community/eslint-comments/require-description": "error",
    },
  },
  {
    files: ["**/*.{ts,tsx,js,mjs,cjs}"],
    ignores: ["**/*.test.{ts,tsx}", "**/test/**", "**/tests/**"],
    rules: { "no-restricted-syntax": ["error", ...noRoleComparisons] },
  },
  {
    // Plain JS config files are not part of any tsconfig project.
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  // Must stay last: turns off formatting rules that conflict with Prettier.
  prettier,
);

/**
 * Extra rules for NestJS apps. Use after `base`: `export default [...base, ...nest];`
 * Nest modules are empty classes decorated with `@Module()`, and controllers rely on
 * parameter decorators, so only those two patterns are relaxed.
 */
export const nest = tseslint.config({
  rules: {
    "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
  },
});
