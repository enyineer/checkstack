import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { field } from "./field";
import { toJsonSchema } from "./schema-utils";

describe("toJsonSchema: hints under a pipe", () => {
  test("keeps the field hints of an object behind z.preprocess", () => {
    const schema = z.object({
      cap: z
        .preprocess(
          (value) => value,
          z.object({
            windowMinutes: field.duration({ label: "Window", storedAs: "min", integer: true }),
          }),
        )
        .optional(),
    });
    const json = toJsonSchema(schema) as {
      properties: { cap: { properties: { windowMinutes: Record<string, unknown> } } };
    };
    expect(json.properties.cap.properties.windowMinutes["x-duration"]).toEqual({
      storedAs: "min",
    });
  });

  test("keeps the hints of a field piped into another schema", () => {
    const schema = z.object({
      mode: field
        .enum(["a", "b"], { labels: { a: "Alpha", b: "Beta" } })
        .pipe(z.enum(["a", "b"])),
    });
    const json = toJsonSchema(schema) as { properties: { mode: Record<string, unknown> } };
    expect(json.properties.mode["x-enum-labels"]).toEqual({
      a: { label: "Alpha" },
      b: { label: "Beta" },
    });
  });

  test("describes the typed value of a field that tidies it", () => {
    const schema = z.object({
      phone: field.ui(
        z.string().min(3).transform((value) => value.trim()).refine((value) => value !== ""),
        { label: "Phone number" },
      ),
      optional: field.ui(z.string().transform(Number).optional(), { label: "Count" }),
    });
    const json = toJsonSchema(schema) as { properties: Record<string, Record<string, unknown>> };
    expect(json.properties.phone).toMatchObject({ type: "string", minLength: 3, title: "Phone number" });
    expect(json.properties.optional.type).toBe("string");
  });

  test("leaves a transform that is no form field open", () => {
    const json = toJsonSchema(z.object({ at: z.string().transform((v) => new Date(v)) })) as {
      properties: { at: Record<string, unknown> };
    };
    expect(json.properties.at.type).toBeUndefined();
  });
});
