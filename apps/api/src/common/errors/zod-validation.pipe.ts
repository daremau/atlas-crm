import { Injectable } from "@nestjs/common";
import type { PipeTransform } from "@nestjs/common";
import type { z } from "zod";

/**
 * Validates params, query or body against a Zod schema, e.g.
 * `@Body(new ZodValidationPipe(schema)) body: Dto`. A failure throws `ZodError`, which the
 * global filter maps to a 400 `VALIDATION_FAILED` Problem Details response.
 */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    return this.schema.parse(value);
  }
}
