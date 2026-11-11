import { Controller, Get, Param, Query } from "@nestjs/common";
import { globalSearchQuerySchema } from "@atlas/contracts";
import type { GlobalSearchQuery, GlobalSearchResponse } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RateLimit } from "../rate-limit/rate-limit.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { SearchService } from "./search.service.js";

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every role
// holds `organization.read`, so every member may search; outsiders get 404 (D-025), exactly as
// for an unknown organization. The route audit and the endpoint x role matrix keep this honest.
@Controller("organizations/:orgId/search")
@OrgScoped()
@RateLimit({ limit: 60, windowSec: 60 })
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  @RequireCapability("organization.read")
  searchAll(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(globalSearchQuerySchema)) query: GlobalSearchQuery,
  ): Promise<GlobalSearchResponse> {
    return this.search.search(user, orgId, query);
  }
}
