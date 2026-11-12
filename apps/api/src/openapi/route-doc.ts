import type { z } from "zod";
import type { Capability } from "@atlas/contracts";

export type HttpMethod = "get" | "post" | "patch" | "delete";

/**
 * One documented operation (D-045). The registry in `registry.ts` is an array of these; the
 * builder turns it into an OpenAPI 3.1 document. `path` uses OpenAPI `{param}` syntax and is
 * relative to the `/api/v1` server (the health check overrides the server, see `rootServer`).
 */
export interface RouteDoc {
  method: HttpMethod;
  path: string;
  summary: string;
  tag: string;
  /**
   * Capability the handler requires (`@RequireCapability`); emitted as `x-required-capability`.
   * A list is any-of and is emitted as an array.
   */
  capability?: Capability | readonly Capability[];
  /** No bearer token needed (`@Public()`). */
  public?: boolean;
  /** Served outside the `/api/v1` prefix. */
  rootServer?: boolean;
  /** Query string, as an object schema (may end in a transform). Each property becomes a query parameter. */
  query?: z.ZodType;
  body?: z.ZodType;
  success: {
    status: number;
    description: string;
    /** Name in `COMPONENT_SCHEMAS`; omitted for 204. */
    schema?: ComponentName;
  };
  /**
   * Error statuses beyond the derived ones. 400 (when the route takes input), 401 (not public),
   * 403 (capability required), 404 (organization routes) and 500 are added automatically.
   */
  errors?: readonly number[];
}

/** Names of the shared response schemas under `components.schemas`. */
export type ComponentName =
  | "ProblemDetails"
  | "HealthLive"
  | "HealthReady"
  | "Me"
  | "OrganizationMembership"
  | "Organization"
  | "OrganizationPage"
  | "Member"
  | "MemberPage"
  | "Invitation"
  | "InvitationPage"
  | "CreateInvitationResponse"
  | "InvitationPreview"
  | "AcceptInvitationResponse"
  | "Company"
  | "CompanyPage"
  | "Activity"
  | "ActivityPage"
  | "AuditEvent"
  | "AuditPage"
  | "Contact"
  | "ContactPage"
  | "Deal"
  | "DealPage"
  | "Pipeline"
  | "PipelinePage"
  | "GlobalSearchResults"
  | "Dashboard"
  | "Task"
  | "TaskPage"
  | "ImportJob"
  | "ImportJobPage"
  | "ImportRejectReport"
  | "AutomationRule"
  | "AutomationRulePage"
  | "OpenApiDocument";
