import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ConfigError, loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import type { ApiConfig } from "@atlas/config";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";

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

  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
  });
  configureApp(app);
  app.enableShutdownHooks();

  await app.listen(config.port);
  app.get(Logger).log(`API listening on ${await app.getUrl()}`, "Bootstrap");
}

await bootstrap();
