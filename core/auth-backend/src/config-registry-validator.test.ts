import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { createAuthConfigValidator } from "./config-registry-validator";

const schema: z.ZodType = z.object({ url: z.string() });

describe("createAuthConfigValidator", () => {
  const validator = createAuthConfigValidator({
    getStrategies: () => [
      { id: "github", config: new Versioned({ version: 1, schema }) },
    ],
  });

  test("serves the config schema of a registered part", () => {
    expect(String(validator.registry.id)).toBe("auth.strategies");
    expect(validator.schemaOf({ typeId: "github" })).toBe(schema);
    expect(validator.schemaOf({ typeId: "missing.part" })).toBeUndefined();
  });

  test("serves the versioned config (migrations included) of a registered part", () => {
    expect(validator.configOf?.({ typeId: "github" })?.version).toBe(1);
    expect(validator.configOf?.({ typeId: "missing.part" })).toBeUndefined();
  });

  test("lists the registered part ids", () => {
    expect(validator.typeIds()).toEqual(["github"]);
  });
});
