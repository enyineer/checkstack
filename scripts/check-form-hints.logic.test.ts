import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { field } from "../core/common/src/field.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import {
  auditFormSchema,
  compareWithBaseline,
  isHumanizableKey,
} from "./check-form-hints.logic.ts";

function audit(schema: z.ZodType) {
  return auditFormSchema({
    owner: "p.part:config",
    jsonSchema: toJsonSchema(schema, { io: "input" }),
  }).map((finding) => finding.id);
}

describe("auditFormSchema", () => {
  test("flags a bare enum, a time-span number and an unreadable key", () => {
    expect(
      audit(
        z.object({
          mode: z.enum(["fast", "safe"]),
          timeoutMs: z.number(),
          X_RAW: z.string(),
        }),
      ),
    ).toEqual([
      "p.part:config#mode:enum-labels",
      "p.part:config#timeoutMs:duration",
      "p.part:config#X_RAW:label",
    ]);
  });

  test("field.* hints satisfy every rule, also nested and optional", () => {
    expect(
      audit(
        z.object({
          mode: field.enum(["fast", "safe"], {
            labels: { fast: "Fast", safe: "Safe" },
          }),
          timeoutMs: field.duration({ label: "Timeout", storedAs: "ms" }),
          nested: z.object({
            intervalSeconds: field
              .duration({ label: "Interval", storedAs: "s" })
              .optional(),
          }),
          X_RAW: z.string().meta({ title: "Raw" }),
          retries: z.number(),
        }),
      ),
    ).toEqual([]);
  });

  test("audits array item objects", () => {
    expect(
      audit(z.object({ rows: z.array(z.object({ waitSeconds: z.number() })) })),
    ).toEqual(["p.part:config#rows[].waitSeconds:duration"]);
  });

  test("humanizable keys are camelCase words", () => {
    expect(isHumanizableKey("retryCount")).toBe(true);
    expect(isHumanizableKey("x")).toBe(false);
    expect(isHumanizableKey("snake_case")).toBe(false);
  });
});

describe("compareWithBaseline", () => {
  test("reports new and fixed findings", () => {
    expect(
      compareWithBaseline({ findings: ["a", "c"], baseline: ["a", "b"] }),
    ).toEqual({ added: ["c"], fixed: ["b"] });
  });
});
