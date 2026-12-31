import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { ScriptHealthCheckStrategy as StrategyScriptHealthCheckStrategy } from "./strategy";
import { InlineScriptCollector as InlineInlineScriptCollector } from "./inline-script-collector";
import { ExecuteCollector as ExecuteExecuteCollector } from "./execute-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyScriptHealthCheckStrategy().config.schema,
  inline: new InlineInlineScriptCollector().config.schema,
  execute: new ExecuteExecuteCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("script config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("inline: rejects a script above 100000 characters", () => {
    expectRejected({
      role: "inline",
      base: { script: "export default {}" },
      patch: { script: "x".repeat(100001) },
    });
  });

  test("inline: rejects more than 100 secret env entries", () => {
    expectRejected({
      role: "inline",
      base: { script: "export default {}" },
      patch: {
        secretEnv: Object.fromEntries(
          Array.from({ length: 101 }, (_, i) => [
            `K${i}`,
            "${{ secrets.token }}",
          ]),
        ),
      },
    });
  });

  test("inline: rejects a secret reference above 256 characters", () => {
    expectRejected({
      role: "inline",
      base: { script: "export default {}" },
      patch: { secretEnv: { K: "${{ secrets." + "x".repeat(300) + " }}" } },
    });
  });

  test("execute: rejects a script above 100000 characters", () => {
    expectRejected({
      role: "execute",
      base: { script: "true" },
      patch: { script: "x".repeat(100001) },
    });
  });

  test("execute: rejects a working directory above 1024 characters", () => {
    expectRejected({
      role: "execute",
      base: { script: "true" },
      patch: { cwd: "x".repeat(1025) },
    });
  });

  test("execute: rejects more than 100 env entries", () => {
    expectRejected({
      role: "execute",
      base: { script: "true" },
      patch: {
        env: Object.fromEntries(
          Array.from({ length: 101 }, (_, i) => [`K${i}`, "v"]),
        ),
      },
    });
  });

  test("execute: rejects an env value above 8192 characters", () => {
    expectRejected({
      role: "execute",
      base: { script: "true" },
      patch: { env: { K: "x".repeat(8193) } },
    });
  });

  test("execute: rejects more than 100 secret env entries", () => {
    expectRejected({
      role: "execute",
      base: { script: "true" },
      patch: {
        secretEnv: Object.fromEntries(
          Array.from({ length: 101 }, (_, i) => [
            `K${i}`,
            "${{ secrets.token }}",
          ]),
        ),
      },
    });
  });
});
