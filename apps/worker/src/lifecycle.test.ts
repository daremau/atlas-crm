import { afterEach, describe, expect, it, vi } from "vitest";
import { startLifecycle } from "./lifecycle.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("startLifecycle", () => {
  it("emits heartbeats until shutdown, then clears the interval and exits with 0", async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const exit = vi.fn();
    const handlers = new Map<string, (signal: NodeJS.Signals) => unknown>();
    const proc = {
      on: (signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => unknown) => {
        handlers.set(signal, handler);
      },
    };

    startLifecycle({ log, exit, proc, heartbeatIntervalMs: 1000 });
    vi.advanceTimersByTime(2000);
    expect(log).toHaveBeenCalledTimes(2);

    await handlers.get("SIGTERM")?.("SIGTERM");
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(5000);
    expect(log).toHaveBeenCalledTimes(3); // 2 heartbeats + stopping message
  });

  it("registers both SIGTERM and SIGINT", async () => {
    const on = vi.fn();
    const { shutdown } = startLifecycle({ log: vi.fn(), exit: vi.fn(), proc: { on } });
    expect(on).toHaveBeenCalledWith("SIGTERM", expect.any(Function));
    expect(on).toHaveBeenCalledWith("SIGINT", expect.any(Function));
    await shutdown("SIGINT");
  });

  it("shuts down through the SIGINT handler like SIGTERM", async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const exit = vi.fn();
    const handlers = new Map<string, (signal: NodeJS.Signals) => unknown>();
    const proc = {
      on: (signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => unknown) => {
        handlers.set(signal, handler);
      },
    };
    startLifecycle({ log, exit, proc, heartbeatIntervalMs: 1000 });
    await handlers.get("SIGINT")?.("SIGINT");
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(log).toHaveBeenCalledWith("worker stopping (SIGINT)");
    vi.useRealTimers();
  });

  it("drains through onShutdown before exiting", async () => {
    const order: string[] = [];
    const onShutdown = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("drained");
    });
    const exit = vi.fn(() => {
      order.push("exited");
    });
    const { shutdown } = startLifecycle({
      log: vi.fn(),
      exit,
      proc: { on: vi.fn() },
      onShutdown,
    });
    await shutdown("SIGTERM");
    expect(onShutdown).toHaveBeenCalledOnce();
    expect(order).toEqual(["drained", "exited"]);
  });
});
