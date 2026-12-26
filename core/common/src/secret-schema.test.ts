import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { toJsonSchema } from "./schema-utils";
import { isSecretFieldPath, pairSecretItems, topLevelSecretFields } from "./secret-schema";
import { secret, validateSecretIds } from "./zod-config";

describe("the JSON Schema a form renders", () => {
  it("marks a secret in every container", () => {
    const json = JSON.stringify(
      toJsonSchema(
        z.object({
          nullable: z.object({ s: secret() }).nullable(),
          union: z.union([z.object({ s: secret() }), z.object({ n: z.number() })]),
          tagged: z.discriminatedUnion("t", [z.object({ t: z.literal("a"), s: secret() })]),
          record: z.record(z.string(), secret()),
          tuple: z.tuple([secret()]),
          both: z.object({ a: z.string() }).and(z.object({ s: secret() })),
          readonly: z.object({ s: secret() }).readonly(),
          list: z.array(secret()),
        }),
      ),
    );
    expect(json.match(/"x-secret":true/g)).toHaveLength(8);
  });
});

describe("validateSecretIds", () => {
  it("finds a secret behind a pipe and refuses one in a recursive schema", () => {
    expect(() =>
      validateSecretIds({
        schema: z.object({ a: z.string().pipe(secret()) }),
        label: "x",
      }),
    ).not.toThrow();
    expect(() =>
      validateSecretIds({
        schema: z.object({ a: z.lazy(() => z.object({ s: secret() })) }),
        label: "x",
      }),
    ).toThrow("z.lazy");
  });
});

describe("topLevelSecretFields", () => {
  it("lists top-level secrets and refuses a nested one, naming it", () => {
    expect(
      topLevelSecretFields({ schema: z.object({ a: secret(), b: z.string() }), label: "x" }),
    ).toEqual(["a"]);
    for (const nested of [
      z.object({ s: secret() }).optional(),
      z.array(z.object({ s: secret() })),
      z.union([z.object({ s: secret() }), z.string()]),
      z.record(z.string(), secret()),
    ]) {
      expect(() =>
        topLevelSecretFields({ schema: z.object({ a: nested }), label: "GitOps type" }),
      ).toThrow(/GitOps type: the secret field\(s\) "a\./);
    }
  });
});

it("matches a value path against the schema", () => {
  const schema = z.object({ hooks: z.array(z.object({ token: secret(), url: z.string() })) });
  expect(isSecretFieldPath({ schema, path: "hooks.3.token" })).toBe(true);
  expect(isSecretFieldPath({ schema, path: "hooks.3.url" })).toBe(false);
  expect(isSecretFieldPath({ schema, path: "hooks" })).toBe(false);
});

it("pairs items by id, then by unchanged content, never by position alone", () => {
  expect(
    pairSecretItems({
      incoming: [{ id: "b", x: 9 }, { x: 1, blank: "" }, { x: 5 }, { id: "new" }],
      stored: [{ x: 1 }, { id: "b", x: 2 }, { x: 3 }],
    }),
  ).toEqual([1, 0, undefined, undefined]);
});
