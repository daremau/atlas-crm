import { z } from "zod";
import { httpUrlSchema, nonEmptySecretSchema } from "./common.js";
import { parseEnv } from "./parse-env.js";
import type { EnvSource } from "./parse-env.js";

export interface WebConfig {
  readonly supabase: {
    readonly url: string;
    readonly publishableKey: string;
  };
  readonly apiUrl: string;
}

/**
 * Public (browser-visible) variables only. Everything here ships to the client, so no secret
 * (service-role key and the like) may ever be added: see the schema test.
 */
export const webConfigSchema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: httpUrlSchema,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: nonEmptySecretSchema,
    NEXT_PUBLIC_API_URL: httpUrlSchema.default("http://localhost:4000"),
  })
  .transform((env): WebConfig =>
    Object.freeze({
      supabase: Object.freeze({
        url: env.NEXT_PUBLIC_SUPABASE_URL,
        publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      }),
      apiUrl: env.NEXT_PUBLIC_API_URL,
    }),
  );

/**
 * Validates the public web configuration. Next.js inlines `NEXT_PUBLIC_*` only where the code
 * reads them literally, so callers must build `env` with literal `process.env.NEXT_PUBLIC_X`
 * reads rather than passing `process.env` itself (see `apps/web/lib/env.ts`).
 */
export function loadWebConfig(env: EnvSource): WebConfig {
  return parseEnv(webConfigSchema, env, "web");
}
