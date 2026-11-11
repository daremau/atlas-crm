import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT_KEY = "rateLimit";

export interface RateLimitWindow {
  /** Requests admitted per window. */
  limit: number;
  /** Window length in seconds (fixed window). */
  windowSec: number;
}

/**
 * Declares a Redis-backed fixed window on a handler or controller (CRM-056); enforced by
 * `RateLimitGuard`. Routes without it are unlimited. Class-level metadata applies to every
 * handler; a handler-level declaration wins (standard `getAllAndOverride` order).
 */
export const RateLimit = (window: RateLimitWindow): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_KEY, window);
