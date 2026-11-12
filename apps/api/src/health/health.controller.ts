import { Public } from "../auth/public.decorator.js";
import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { HealthService } from "./health.service.js";

@Controller("health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Public()
  @Get("live")
  live(): { status: "ok" } {
    return { status: "ok" };
  }

  /**
   * Readiness (CRM-065): 200 when Postgres and Redis both answer, 503 otherwise, with the
   * per-dependency breakdown in the body. Public and prefix-excluded like `live`, so load
   * balancers can probe it without credentials.
   */
  @Public()
  @Get("ready")
  async ready(@Res({ passthrough: true }) res: Response): Promise<unknown> {
    const result = await this.health.checkReady();
    res.status(result.status === "ok" ? 200 : 503);
    return result;
  }
}
