import type { Logger } from "@atlas/logger";
import { makeDealStageChangedHandler } from "./deal-stage-changed.js";
import type { EventDeliveryRepository } from "./deliveries.js";
import type { HandlerRegistry } from "../dispatcher.js";

/**
 * The worker's consumer registry (CRM-038): job `type` → handler. Unknown types never reach
 * here as keys — `dispatchJob` acknowledges them with a warning before lookup.
 */
export function createEventHandlers(
  deliveries: EventDeliveryRepository,
  logger: Logger,
): HandlerRegistry {
  return {
    "deal.stage_changed": makeDealStageChangedHandler(deliveries, logger),
  };
}
