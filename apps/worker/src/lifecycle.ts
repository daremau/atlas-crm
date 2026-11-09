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
  /**
   * Runs between the stopping log and the exit (CRM-037): the worker drains its in-flight
   * jobs here. A throw still exits 0 — the signal was honoured; the failure is already logged
   * by whoever threw it.
   */
  onShutdown?: () => Promise<void>;
}

/**
 * Starts the heartbeat and registers SIGTERM/SIGINT handlers that stop it, drain through
 * `onShutdown`, and exit cleanly.
 */
export function startLifecycle(options: LifecycleOptions): {
  shutdown: (signal: NodeJS.Signals) => Promise<void>;
} {
  const {
    log,
    exit,
    proc = process,
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
    onShutdown,
  } = options;

  const heartbeat = setInterval(() => {
    log("worker heartbeat");
  }, heartbeatIntervalMs);

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    clearInterval(heartbeat);
    log(`worker stopping (${signal})`);
    await onShutdown?.();
    exit(0);
  };

  proc.on("SIGTERM", (signal) => {
    void shutdown(signal);
  });
  proc.on("SIGINT", (signal) => {
    void shutdown(signal);
  });
  return { shutdown };
}
