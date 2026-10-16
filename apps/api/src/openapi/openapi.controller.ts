import { Controller, Get, Inject } from "@nestjs/common";
import type { ApiConfig } from "@atlas/config";
import { Public } from "../auth/public.decorator.js";
import { DomainError } from "../common/errors/domain-error.js";
import { API_CONFIG } from "../config/config.tokens.js";
import { buildOpenApiDocument } from "./build-document.js";

/**
 * `GET /api/v1/docs`: the OpenAPI 3.1 document as JSON (D-045). Public, because it describes
 * routes, not data, but only outside production, where it answers 404 like any unknown route.
 */
@Public()
@Controller("docs")
export class OpenApiController {
  private readonly document = buildOpenApiDocument();

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  @Get()
  get(): unknown {
    if (this.config.nodeEnv === "production") {
      throw new DomainError("NOT_FOUND", { detail: "Not found." });
    }
    return this.document;
  }
}
