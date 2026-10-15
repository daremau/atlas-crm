import type { Role } from "@atlas/contracts";
import type { RequestUser } from "../../auth/request-user.js";

declare global {
  // Express's request type is extended through its global namespace; there is no other hook.
  namespace Express {
    interface Request {
      /** Set by `AuthGuard` on authenticated routes. */
      user?: RequestUser;
      /** Set by `OrganizationMembershipGuard` on organization-scoped routes. */
      membership?: { organizationId: string; role: Role };
    }
  }
}
