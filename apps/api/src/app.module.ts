import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { ApiConfig } from "@atlas/config";
import { ApiConfigModule } from "./config/config.module.js";
import { HealthModule } from "./health/health.module.js";

@Module({})
export class AppModule {
  static forRoot(config: ApiConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [ApiConfigModule.forRoot(config), HealthModule],
    };
  }
}
