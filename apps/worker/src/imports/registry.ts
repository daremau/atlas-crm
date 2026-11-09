import type { Logger } from "@atlas/logger";
import { IMPORT_JOB_TYPE } from "@atlas/contracts";
import type { HandlerRegistry } from "../dispatcher.js";
import { makeImportContactsHandler } from "./handler.js";
import type { ImportJobStore, OpenImportCsv } from "./handler.js";

export interface ImportHandlerDeps {
  jobs: ImportJobStore;
  openCsv: OpenImportCsv;
}

/** Queue `type` → handler for the import pipeline. Merged with the domain-event handlers. */
export function createImportHandlers(deps: ImportHandlerDeps, logger: Logger): HandlerRegistry {
  return {
    [IMPORT_JOB_TYPE]: makeImportContactsHandler(deps.jobs, deps.openCsv, logger),
  };
}
