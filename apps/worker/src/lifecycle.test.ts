import { afterEach, describe, expect, it, vi } from "vitest";
import { startLifecycle } from "./lifecycle.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("startLifecycle", () => {
  it("emits heartbeats until shutdown, then clears the interval and exits with 0", () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const exit = vi.fn();
    const handlers = new Map<string, (signal: NodeJS.Signals) => void>();
    const proc = {
      on: (signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => void) => {
        handlers.set(signal, handler);
      },
    };

    startLifecycle({ log, exit, proc, heartbeatIntervalMs: 1000 });
    vi.advanceTimersByTime(2000);
    expect(log).toHaveBeenCalledTimes(2);

    handlers.get("SIGTERM")?.("SIGTERM");
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(5000);
    expect(log).toHaveBeenCalledTimes(3); // 2 heartbeats + stopping message
  });

  it("registers both SIGTERM and SIGINT", () => {
    const on = vi.fn();
    const { shutdown } = startLifecycle({ log: vi.fn(), exit: vi.fn(), proc: { on } });
    expect(on).toHaveBeenCalledWith("SIGTERM", shutdown);
    expect(on).toHaveBeenCalledWith("SIGINT", shutdown);
    shutdown("SIGINT");
  });
});
