import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createAuthConfigValidator } from "./config-registry-validator";

const schema: z.ZodType = z.object({ url: z.string() });

describe("createAuthConfigValidator", () => {
  const validator = createAuthConfigValidator({
    getStrategies: () => [{ id: "github", configSchema: schema }],
  });

  test("serves the config schema of a registered part", () => {
    expect(String(validator.registry.id)).toBe("auth.strategies");
    expect(validator.schemaOf({ typeId: "github" })).toBe(schema);
    expect(validator.schemaOf({ typeId: "missing.part" })).toBeUndefined();
  });

  test("lists the registered part ids", () => {
    expect(validator.typeIds()).toEqual(["github"]);
  });
});
