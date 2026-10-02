import "reflect-metadata";
import { Logger, RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: "health/live", method: RequestMethod.GET }],
  });
  app.enableShutdownHooks();

  const port = Number(process.env["API_PORT"] ?? 4000);
  await app.listen(port);
  new Logger("Bootstrap").log(`API listening on ${await app.getUrl()}`);
}

await bootstrap();
