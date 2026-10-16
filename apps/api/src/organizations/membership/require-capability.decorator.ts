import { SetMetadata } from "@nestjs/common";
import type { Capability } from "@atlas/contracts";

export const REQUIRED_CAPABILITY_KEY = "requiredCapability";

/** One capability, or an any-of list (D-054: `["deals.write.all", "deals.write.own"]`). */
export type CapabilityRequirement = Capability | readonly Capability[];

/** The capabilities behind a requirement, as a list. */
export function requiredCapabilities(requirement: CapabilityRequirement): readonly Capability[] {
  return typeof requirement === "string" ? [requirement] : requirement;
}

/**
 * Declares the capability a handler needs; enforced by `CapabilityGuard` (AGENTS.md section 9).
 * A list means ANY of them is enough. That is how `*.write.all` / `*.write.own` pairs are
 * declared: the guard admits both kinds of caller and the service then enforces ownership on the
 * loaded record (`canWriteOwned`).
 */
export const RequireCapability = (requirement: CapabilityRequirement): MethodDecorator =>
  SetMetadata(REQUIRED_CAPABILITY_KEY, requirement);
