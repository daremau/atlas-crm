import { describe, expect, it } from "vitest";
import { z, ZodError } from "zod";
import { zodErrorsToFieldErrors } from "./problem-details.filter.js";
import { ZodValidationPipe } from "./zod-validation.pipe.js";

const schema = z.object({ name: z.string().min(1), nested: z.object({ n: z.number() }) });

describe("ZodValidationPipe", () => {
  const pipe = new ZodValidationPipe(schema);

  it("returns the parsed value", () => {
    expect(pipe.transform({ name: "a", nested: { n: 1 }, extra: true })).toEqual({
      name: "a",
      nested: { n: 1 },
    });
  });

  it("throws a ZodError whose paths are dot-joined", () => {
    try {
      pipe.transform({ name: "", nested: { n: "x" } });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ZodError);
      const paths = zodErrorsToFieldErrors(error as ZodError).map((e) => e.path);
      expect(paths).toEqual(["name", "nested.n"]);
    }
  });
});
