import { Global, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "./config.tokens.js";

/** Makes the already-validated `ApiConfig` injectable everywhere via `@Inject(API_CONFIG)`. */
@Global()
@Module({})
export class ApiConfigModule {
  static forRoot(config: ApiConfig): DynamicModule {
    return {
      module: ApiConfigModule,
      providers: [{ provide: API_CONFIG, useValue: config }],
      exports: [API_CONFIG],
    };
  }
}
