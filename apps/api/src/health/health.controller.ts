import { Public } from "../auth/public.decorator.js";
import { Controller, Get } from "@nestjs/common";

@Public()
@Controller("health")
export class HealthController {
  @Get("live")
  live(): { status: "ok" } {
    return { status: "ok" };
  }
}
