import "reflect-metadata";
import { Logger, RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigError, loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import type { ApiConfig } from "@atlas/config";
import { AppModule } from "./app.module.js";

/** Fail fast: an invalid environment stops the process before Nest boots. */
function loadConfigOrExit(): ApiConfig {
  try {
    loadEnvFileIfPresent();
    return loadApiConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function bootstrap(): Promise<void> {
  const config = loadConfigOrExit();

  const app = await NestFactory.create(AppModule.forRoot(config));
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: "health/live", method: RequestMethod.GET }],
  });
  app.enableShutdownHooks();

  await app.listen(config.port);
  new Logger("Bootstrap").log(`API listening on ${await app.getUrl()}`);
}

await bootstrap();
