import { beforeAll, describe, expect, it } from "bun:test";
import { loadAjv } from "./ajv-loader";
import { z } from "zod";
import { defineForm, field, toJsonSchema } from "@checkstack/common";

import type { JsonSchema } from "./types";
import {
  validateAgainstJsonSchema,
  validateWithZod,
  visibleProblems,
} from "./schemaValidation.logic";

// Ajv / the XML parser load lazily in the app; the app primes them on mount.
beforeAll(async () => {
  await loadAjv();
});

const form = defineForm(
  z.object({
    url: field.text({ label: "URL", format: "url" }),
    email: field.text({ label: "Contact", format: "email" }).optional(),
    timeoutMs: field.duration({ storedAs: "ms", label: "Timeout", min: "1s", max: "1min" }),
    retries: field.number({ label: "Retries", min: 0, max: 5, integer: true }),
    token: field.secret({ label: "Token" }),
    mode: field.enum(["a", "b"], { label: "Mode", labels: { a: "A", b: "B" } }).optional(),
  }),
  { sections: [] },
);
const jsonSchema = form.toJsonSchema() as JsonSchema;

describe("validateWithZod", () => {
  it("reports every problem with a readable message", () => {
    const problems = validateWithZod({
      schema: form.schema,
      jsonSchema,
      value: { url: "nope", email: "x", timeoutMs: 10, retries: 9, token: "" },
    });
    const byPath = Object.fromEntries(problems.map((problem) => [problem.path, problem]));
    expect(byPath.url).toEqual({ path: "url", kind: "format", message: "Enter a full URL, e.g. https://example.com." });
    expect(byPath.email.kind).toBe("format");
    expect(byPath.timeoutMs.message).toBe("Enter a time from 1 second to 1 minute.");
    expect(byPath.retries).toEqual({ path: "retries", kind: "range", message: "Enter a number from 0 to 5." });
    expect(byPath.token).toEqual({ path: "token", kind: "required", message: "Enter a token." });
  });

  it("skips a blank secret kept from the stored value", () => {
    const problems = validateWithZod({
      schema: form.schema,
      jsonSchema,
      value: { url: "https://a.example", timeoutMs: 5000, retries: 1, token: "" },
      keepExistingSecretFields: ["token"],
    });
    expect(problems).toEqual([]);
  });
});

describe("validateAgainstJsonSchema", () => {
  it("validates bounds, formats and required fields from the JSON Schema alone", () => {
    const problems = validateAgainstJsonSchema({
      schema: jsonSchema,
      value: { url: "nope", timeoutMs: 120_000, retries: 1 },
    });
    const byPath = Object.fromEntries(problems.map((problem) => [problem.path, problem.message]));
    expect(byPath.url).toBe("Enter a full URL, e.g. https://example.com.");
    expect(byPath.timeoutMs).toBe("Enter a time from 1 second to 1 minute.");
    expect(byPath.token).toBe("Enter a token.");
  });

  it("ignores fields hidden by a condition", () => {
    const schema = toJsonSchema(
      z.object({ mode: z.enum(["a", "b"]), extra: z.string() }),
    ) as JsonSchema;
    schema.properties!.extra["x-hidden-when"] = { mode: ["a"] };
    expect(validateAgainstJsonSchema({ schema, value: { mode: "a" } })).toEqual([]);
  });
});

describe("visibleProblems", () => {
  const problems = [
    { path: "url", kind: "format" as const, message: "bad url" },
    { path: "token", kind: "required" as const, message: "Token is required." },
  ];

  it("shows only format problems of left fields before the first submit", () => {
    expect(visibleProblems({ problems, submitted: false, blurred: new Set() })).toEqual({});
    expect(visibleProblems({ problems, submitted: false, blurred: new Set(["url", "token"]) })).toEqual({
      url: "bad url",
    });
  });

  it("shows every problem after a submit", () => {
    expect(visibleProblems({ problems, submitted: true, blurred: new Set() })).toEqual({
      url: "bad url",
      token: "Token is required.",
    });
  });
});
