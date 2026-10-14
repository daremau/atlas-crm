import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { createRemoteJWKSet } from "jose";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "../config/config.tokens.js";
import { JWKS } from "./auth.tokens.js";
import { AuthGuard } from "./auth.guard.js";
import { issuerFor, JwtVerifier } from "./jwt-verifier.js";

@Module({
  providers: [
    {
      // Fetched once and cached by jose; there is no Auth call per request. Tests override it.
      // timeoutDuration 5s (jose default 5s, stated explicitly) bounds a slow JWKS fetch;
      // cooldownDuration 30s (jose default) limits refetches when an unknown kid arrives.
      provide: JWKS,
      inject: [API_CONFIG],
      useFactory: (config: ApiConfig) =>
        createRemoteJWKSet(new URL(`${issuerFor(config.supabase.url)}/.well-known/jwks.json`), {
          timeoutDuration: 5000,
          cooldownDuration: 30_000,
        }),
    },
    JwtVerifier,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [JwtVerifier],
})
export class AuthModule {}
