import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

export interface Profile {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

@Injectable()
export class ProfilesRepository {
  constructor(private readonly logger: PinoLogger) {}

  async findById(client: UserSupabaseClient, id: string): Promise<Profile | null> {
    const { data, error } = await client
      .from("profiles")
      .select("id, display_name, avatar_url")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      this.logger.error({ operation: "profiles.findById", err: error }, "Profile query failed");
      throw new DomainError("INTERNAL_ERROR", { cause: error });
    }
    if (data === null) return null;
    return { id: data.id, displayName: data.display_name, avatarUrl: data.avatar_url };
  }
}
