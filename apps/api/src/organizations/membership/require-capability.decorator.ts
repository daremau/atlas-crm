import { SetMetadata } from "@nestjs/common";
import type { Capability } from "@atlas/contracts";

export const REQUIRED_CAPABILITY_KEY = "requiredCapability";

/** Declares the capability a handler needs; enforced by `CapabilityGuard` (AGENTS.md section 9). */
export const RequireCapability = (capability: Capability): MethodDecorator =>
  SetMetadata(REQUIRED_CAPABILITY_KEY, capability);
