import { describe, expect, it } from "vitest";
import { IMPORT_JOB_TYPE } from "@atlas/contracts";
import { createImportHandlers } from "./registry.js";
import type { ImportJobStore } from "./handler.js";
import { createEventHandlers } from "../events/registry.js";
import type { AutomationExecutor } from "../automations/executor.js";
import type { AutomationRepository } from "../automations/repository.js";
import type { EventDeliveryRepository } from "../events/deliveries.js";

describe("handler registries", () => {
  it("maps the import job type to a handler", () => {
    const registry = createImportHandlers(
      {
        jobs: {} as unknown as ImportJobStore,
        openCsv: () => Promise.resolve([] as unknown as AsyncIterable<Buffer>),
      },
      {} as never,
    );
    expect(Object.keys(registry)).toEqual([IMPORT_JOB_TYPE]);
    expect(typeof registry[IMPORT_JOB_TYPE]).toBe("function");
  });

  it("maps deal.stage_changed to a handler", () => {
    const registry = createEventHandlers(
      {} as unknown as EventDeliveryRepository,
      {} as unknown as AutomationRepository,
      {} as unknown as AutomationExecutor,
      {} as never,
    );
    expect(Object.keys(registry)).toEqual(["deal.stage_changed"]);
    expect(typeof registry["deal.stage_changed"]).toBe("function");
  });
});
