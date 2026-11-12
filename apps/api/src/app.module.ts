import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import type { ApiConfig } from "@atlas/config";
import type { DestinationStream } from "pino";
import { AuthModule } from "./auth/auth.module.js";
import { AuditModule } from "./audit/audit.module.js";
import { AutomationsModule } from "./automations/automations.module.js";
import { ProblemDetailsFilter } from "./common/errors/problem-details.filter.js";
import { createHttpLoggerOptions } from "./common/logging/http-logger.js";
import { CompaniesModule } from "./companies/companies.module.js";
import { ActivitiesModule } from "./activities/activities.module.js";
import { ContactsModule } from "./contacts/contacts.module.js";
import { DashboardModule } from "./dashboard/dashboard.module.js";
import { DealsModule } from "./deals/deals.module.js";
import { PipelinesModule } from "./pipelines/pipelines.module.js";
import { RateLimitModule } from "./rate-limit/rate-limit.module.js";
import { SearchModule } from "./search/search.module.js";
import { ApiConfigModule } from "./config/config.module.js";
import { API_CONFIG } from "./config/config.tokens.js";
import { HealthModule } from "./health/health.module.js";
import { ImportsModule } from "./imports/imports.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { MembersModule } from "./members/members.module.js";
import { MeModule } from "./me/me.module.js";
import { OpenApiModule } from "./openapi/openapi.module.js";
import { OrganizationsModule } from "./organizations/organizations.module.js";
import { OutboxModule } from "./outbox/outbox.module.js";
import { SupabaseModule } from "./supabase/supabase.module.js";
import { TasksModule } from "./tasks/tasks.module.js";
import { TracingModule } from "./tracing/tracing.module.js";

export interface AppModuleOptions {
  /** Log destination override (tests capture output in memory). Defaults to stdout. */
  logDestination?: DestinationStream;
}

@Module({})
export class AppModule {
  static forRoot(config: ApiConfig, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ApiConfigModule.forRoot(config),
        LoggerModule.forRootAsync({
          inject: [API_CONFIG],
          useFactory: (apiConfig: ApiConfig) => ({
            pinoHttp: createHttpLoggerOptions(apiConfig, options.logDestination),
          }),
        }),
        SupabaseModule,
        AuthModule,
        ActivitiesModule,
        AuditModule,
        AutomationsModule,
        CompaniesModule,
        ContactsModule,
        DashboardModule,
        DealsModule,
        PipelinesModule,
        RateLimitModule,
        SearchModule,
        HealthModule,
        ImportsModule,
        InvitationsModule,
        MeModule,
        MembersModule,
        OpenApiModule,
        OrganizationsModule,
        OutboxModule,
        TasksModule,
        TracingModule,
      ],
      providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
    };
  }
}
