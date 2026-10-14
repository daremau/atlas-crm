import { Module } from "@nestjs/common";
import { MeController } from "./me.controller.js";
import { MeService } from "./me.service.js";
import { ProfilesRepository } from "./profiles.repository.js";

@Module({ controllers: [MeController], providers: [MeService, ProfilesRepository] })
export class MeModule {}
