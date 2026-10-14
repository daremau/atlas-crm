import { Inject, Injectable } from "@nestjs/common";
import { errors, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";
import { z } from "zod";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "../config/config.tokens.js";
import { DomainError } from "../common/errors/domain-error.js";
import { JWKS } from "./auth.tokens.js";
import { createRequestUser } from "./request-user.js";
import type { RequestUser } from "./request-user.js";

/** Only asymmetric algorithms: HS256 and `none` must never be accepted. */
const ALLOWED_ALGORITHMS = ["ES256", "RS256"];

/** jose errors that mean "this token is bad". Everything else is treated as a server failure. */
const INVALID_TOKEN_ERRORS = [
  errors.JWSSignatureVerificationFailed,
  errors.JWTClaimValidationFailed,
  errors.JWSInvalid,
  errors.JWTInvalid,
  errors.JWKSNoMatchingKey,
  errors.JOSEAlgNotAllowed,
];

const claimsSchema = z.object({
  sub: z.uuid(),
  role: z.literal("authenticated"),
  email: z.string().optional(),
});

export function issuerFor(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1`;
}

@Injectable()
export class JwtVerifier {
  private readonly issuer: string;

  constructor(
    @Inject(JWKS) private readonly jwks: JWTVerifyGetKey,
    @Inject(API_CONFIG) config: ApiConfig,
  ) {
    this.issuer = issuerFor(config.supabase.url);
  }

  /** Verifies signature, expiry, issuer and audience locally, then checks the required claims. */
  async verify(token: string): Promise<RequestUser> {
    let payload: unknown;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        algorithms: ALLOWED_ALGORITHMS,
        issuer: this.issuer,
        audience: "authenticated",
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        throw new DomainError("AUTH_TOKEN_EXPIRED", { cause: error });
      }
      if (INVALID_TOKEN_ERRORS.some((type) => error instanceof type)) {
        throw new DomainError("AUTH_INVALID_TOKEN", { cause: error });
      }
      // Anything else (JWKS timeout, unreachable endpoint, malformed JWKS, bugs) is an
      // infrastructure failure, not the client's fault: surface a 500, never a 401, so clients do
      // not sign users out during an outage.
      throw new DomainError("INTERNAL_ERROR", { cause: error });
    }

    // `role` rejects the publishable/anon key and service-role tokens used as a Bearer.
    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) {
      throw new DomainError("AUTH_INVALID_TOKEN", { cause: claims.error });
    }
    return createRequestUser(claims.data.sub, claims.data.email ?? "", token);
  }
}
