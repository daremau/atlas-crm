import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller.js";
import type { ReadinessResult } from "./health.service.js";
import { HealthService } from "./health.service.js";

const ready: ReadinessResult = {
  status: "ok",
  checks: {
    postgres: { status: "up", latencyMs: 1 },
    redis: { status: "up", latencyMs: 1 },
  },
};

function response() {
  let status = 0;
  return {
    res: { status: (code: number): void => void (status = code) },
    code: () => status,
  };
}

describe("HealthController", () => {
  it("reports liveness", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: {} }],
    }).compile();

    expect(moduleRef.get(HealthController).live()).toEqual({ status: "ok" });
  });

  it("maps a ready service result to its status code", async () => {
    const checkReady = (): Promise<ReadinessResult> => Promise.resolve(ready);
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: { checkReady } }],
    }).compile();
    const controller = moduleRef.get(HealthController);

    const ok = response();
    await expect(controller.ready(ok.res as never)).resolves.toEqual(ready);
    expect(ok.code()).toBe(200);

    const down: ReadinessResult = {
      status: "unavailable",
      checks: {
        postgres: { status: "up", latencyMs: 1 },
        redis: { status: "down", latencyMs: 2 },
      },
    };
    const failing = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: HealthService, useValue: { checkReady: () => Promise.resolve(down) } },
      ],
    }).compile();
    const failed = response();
    await expect(failing.get(HealthController).ready(failed.res as never)).resolves.toEqual(down);
    expect(failed.code()).toBe(503);
  });
});
