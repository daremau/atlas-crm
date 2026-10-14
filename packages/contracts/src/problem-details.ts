import { z } from "zod";
import { ERROR_CODE_VALUES } from "./errors.js";

/** RFC 9457 Problem Details body returned for every API error (`application/problem+json`). */
export const problemDetailsSchema = z.object({
  type: z.string().min(1),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().optional(),
  code: z.enum(ERROR_CODE_VALUES),
  requestId: z.string().min(1),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
