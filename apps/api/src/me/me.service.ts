import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { MeResponse } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { ProfilesRepository } from "./profiles.repository.js";

@Injectable()
export class MeService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly profiles: ProfilesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async getMe(user: RequestUser): Promise<MeResponse> {
    const startedAt = performance.now();
    const profile = await this.profiles.findById(this.supabase.forUser(user), user.id);
    if (profile === null) {
      throw new DomainError("NOT_FOUND", { detail: "Profile not found." });
    }
    this.logger.debug(
      {
        operation: "me.get",
        userId: user.id,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Loaded current user",
    );
    return {
      id: profile.id,
      email: user.email,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
    };
  }
}
