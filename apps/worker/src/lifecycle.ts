export const HEARTBEAT_INTERVAL_MS = 30_000;

export type LogFn = (message: string) => void;

export interface ShutdownProcess {
  on(signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => void): unknown;
}

export interface LifecycleOptions {
  log: LogFn;
  /** Injected so tests never call `process.exit`. */
  exit: (code: number) => void;
  /** Injected for the same reason: tests pass a fake signal source. */
  proc?: ShutdownProcess;
  heartbeatIntervalMs?: number;
}

/**
 * Starts the heartbeat and registers SIGTERM/SIGINT handlers that stop it and exit cleanly.
 * Later issues (CRM-037) extend shutdown to drain queues and close connections.
 */
export function startLifecycle(options: LifecycleOptions): {
  shutdown: (signal: NodeJS.Signals) => void;
} {
  const { log, exit, proc = process, heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS } = options;

  const heartbeat = setInterval(() => {
    log("worker heartbeat");
  }, heartbeatIntervalMs);

  const shutdown = (signal: NodeJS.Signals): void => {
    clearInterval(heartbeat);
    log(`worker stopping (${signal})`);
    exit(0);
  };

  proc.on("SIGTERM", shutdown);
  proc.on("SIGINT", shutdown);
  return { shutdown };
}
