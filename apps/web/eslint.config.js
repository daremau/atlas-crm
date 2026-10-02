import { base } from "@atlas/eslint-config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...base,
  ...nextVitals,
  ...nextTs,
  {
    // eslint-plugin-react 7.x auto-detection calls context.getFilename(), removed in ESLint 10.
    settings: { react: { version: "19.3" } },
  },
  {
    // Next and shadcn generate this file; it is ignored by Next's defaults too.
    ignores: ["next-env.d.ts"],
  },
];

export default config;
