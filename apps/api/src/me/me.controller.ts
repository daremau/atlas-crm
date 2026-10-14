import { Controller, Get } from "@nestjs/common";
import type { MeResponse } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { MeService } from "./me.service.js";

@Controller("me")
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get()
  getMe(@CurrentUser() user: RequestUser): Promise<MeResponse> {
    return this.me.getMe(user);
  }
}
