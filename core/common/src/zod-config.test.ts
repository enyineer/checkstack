import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  configNumber,
  configString,
  secret,
  getConfigMeta,
  isDestinationSchema,
  getSecretId,
  validateSecretIds,
  withConfigMeta,
} from "./zod-config";

describe("getConfigMeta / unwrapSchema — multi-level wrapper unwrapping", () => {
  test("finds meta on a plain configString", () => {
    const field = configString({ "x-templatable": true });
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  test("finds meta through a single .optional() wrapper", () => {
    const field = configString({ "x-templatable": true }).optional();
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  test("finds meta through a single .default() wrapper", () => {
    const field = configString({ "x-templatable": true }).default("");
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  test("finds meta through a single .nullable() wrapper", () => {
    const field = configString({ "x-templatable": true }).nullable();
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  // Regression: the old single-pass unwrap stopped after one level and returned
  // `undefined` for a field wrapped in `.optional().default()` (two layers).
  test("finds meta through .optional().default() — two wrapper levels", () => {
    const field = configString({ "x-templatable": true }).optional().default("");
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  test("finds meta through .default().optional() — reversed two wrapper levels", () => {
    const field = configString({ "x-templatable": true }).default("").optional();
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  // Regression: `withConfigMeta(requestTimeoutMs(), { "x-help": ... })` put the
  // meta on the `.default()` wrapper, which the unwrap skipped, so the help was
  // silently dropped from the served JSON Schema.
  test("keeps meta registered on a wrapper, merged over the inner meta", () => {
    const field = withConfigMeta(
      {
        schema: configNumber({ "x-destination": true }).min(1).default(5),
        meta: { "x-help": { summary: "How long to wait." } },
      },
    );
    expect(getConfigMeta(field)).toEqual({
      "x-destination": true,
      "x-help": { summary: "How long to wait." },
    });
  });

  test("the outermost wrapper meta wins over inner meta for the same key", () => {
    const field = withConfigMeta(
      {
        schema: withConfigMeta({
          schema: configString({ "x-help": { summary: "inner" } }).optional(),
          meta: {
            "x-help": { summary: "middle" },
          },
        }).default("x"),
        meta: { "x-help": { summary: "outer" } },
      },
    );
    expect(getConfigMeta(field)?.["x-help"]?.summary).toBe("outer");
  });

  test("finds meta through .nullable().optional() — two wrapper levels", () => {
    const field = secret().nullable().optional();
    expect(getConfigMeta(field)?.["x-secret"]).toBe(true);
  });

  test("finds meta through three wrapper levels (.optional().nullable().default())", () => {
    const field = configString({ "x-templatable": true })
      .optional()
      .nullable()
      .default(null);
    expect(getConfigMeta(field)?.["x-templatable"]).toBe(true);
  });

  test("returns undefined for a plain z.string() with no registered meta", () => {
    const field = z.string().optional();
    expect(getConfigMeta(field)).toBeUndefined();
  });
});

describe("secret / getSecretId", () => {
  test("secret marks x-secret and carries a stable x-secret-id", () => {
    const field = secret({ id: "apiToken" });
    expect(getConfigMeta(field)?.["x-secret"]).toBe(true);
    expect(getSecretId(field)).toBe("apiToken");
  });

  test("a secret without an id has none until a schema is prepared for extraction", () => {
    const field = secret();
    expect(getSecretId(field)).toBeUndefined();
  });
});

describe("validateSecretIds", () => {
  test("passes for a flat schema of secret fields", () => {
    const schema = z.object({
      host: z.string(),
      password: secret({ id: "password" }).optional(),
      token: secret({ id: "token" }),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).not.toThrow();
  });

  test("derives the id of an id-less secret from its field path", () => {
    const password = secret();
    const nested = secret();
    const schema = z.object({
      password,
      auth: z.object({ token: nested.optional() }),
    });
    validateSecretIds({ schema, label: "s" });
    expect(getSecretId(password)).toBe("password");
    expect(getSecretId(nested)).toBe("auth.token");
  });

  test("an explicit id wins over the field path", () => {
    const field = secret({ id: "stable" });
    validateSecretIds({ schema: z.object({ renamed: field }), label: "s" });
    expect(getSecretId(field)).toBe("stable");
  });

  test("an id-less secret inside an array is rejected (nothing to derive a key from)", () => {
    const schema = z.object({ targets: z.array(z.object({ token: secret() })) });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /nested inside an array/,
    );
  });

  test("throws on a duplicate x-secret-id within one object", () => {
    const schema = z.object({
      a: secret({ id: "dup" }),
      b: secret({ id: "dup" }),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /duplicate x-secret-id "dup"/,
    );
  });

  test("rejects an x-secret field nested inside an array (mis-keys at run time)", () => {
    const schema = z.object({
      targets: z.array(
        z.object({ token: secret({ id: "token" }) }),
      ),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /nested inside an array/,
    );
  });

  test("rejects an x-secret field nested inside a z.record (never extracted)", () => {
    const schema = z.object({
      creds: z.record(z.string(), secret({ id: "token" })),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /nested inside a record/,
    );
  });

  test("rejects an x-secret field nested inside a z.tuple", () => {
    const schema = z.object({
      pair: z.tuple([z.string(), secret({ id: "token" })]),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /nested inside a tuple/,
    );
  });

  test("rejects an x-secret field composed via z.intersection / .and() (never extracted)", () => {
    const schema = z
      .object({ host: z.string() })
      .and(z.object({ password: secret({ id: "password" }) }));
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /nested inside an intersection/,
    );
  });

  test("allows a NON-secret z.record alongside a top-level secret", () => {
    const schema = z.object({
      labels: z.record(z.string(), z.string()),
      apiToken: secret({ id: "apiToken" }),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).not.toThrow();
  });

  test("descends into arrays of objects to flag a missing id first", () => {
    // A missing-id error can surface before the array check depending on order;
    // either way an array-nested x-secret must NOT pass boot.
    const schema = z.object({
      targets: z.array(
        z.object({ token: secret() }),
      ),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow();
  });

  test("allows the SAME id across mutually-exclusive union branches", () => {
    // Only one branch is ever populated at run time, so reusing "secret" is
    // safe and must NOT be flagged as a duplicate.
    const schema = z.discriminatedUnion("type", [
      z.object({ type: z.literal("basic"), secret: secret({ id: "secret" }) }),
      z.object({ type: z.literal("token"), secret: secret({ id: "secret" }) }),
    ]);
    expect(() => validateSecretIds({ schema, label: "s" })).not.toThrow();
  });

  test("still flags an id colliding with an ancestor across a union", () => {
    const schema = z.object({
      shared: secret({ id: "x" }),
      variant: z.union([
        z.object({ inner: secret({ id: "x" }) }),
        z.object({ other: secret({ id: "y" }) }),
      ]),
    });
    expect(() => validateSecretIds({ schema, label: "s" })).toThrow(
      /duplicate x-secret-id "x"/,
    );
  });
});

describe("isDestinationSchema", () => {
  test("detects x-destination on a templatable string through .describe()", () => {
    const field = configString({
      "x-templatable": true,
      "x-destination": true,
    }).describe("Host");
    expect(isDestinationSchema(field)).toBe(true);
  });

  test("detects x-destination on a refined, defaulted number", () => {
    const field = configNumber({ "x-destination": true })
      .int()
      .min(1)
      .max(65_535)
      .default(22)
      .describe("Port");
    expect(isDestinationSchema(field)).toBe(true);
  });

  test("detects x-destination through .optional()", () => {
    const field = configString({ "x-destination": true }).optional();
    expect(isDestinationSchema(field)).toBe(true);
  });

  test("is false for an unmarked field", () => {
    expect(isDestinationSchema(configString({}))).toBe(false);
    expect(isDestinationSchema(z.string())).toBe(false);
  });
});
