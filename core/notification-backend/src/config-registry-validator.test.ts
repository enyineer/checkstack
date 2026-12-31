import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createNotificationConfigValidator } from "./config-registry-validator";

const schema: z.ZodType = z.object({ url: z.string() });

describe("createNotificationConfigValidator", () => {
  const validator = createNotificationConfigValidator({
    strategyRegistry: {
      getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === "smtp.smtp" ? { qualifiedId: "smtp.smtp", config: { schema } } : undefined),
      getStrategies: () => [{ qualifiedId: "smtp.smtp", config: { schema } }],
    },
  });

  test("serves the config schema of a registered part", () => {
    expect(String(validator.registry.id)).toBe("notification.strategies");
    expect(validator.schemaOf({ typeId: "smtp.smtp" })).toBe(schema);
    expect(validator.schemaOf({ typeId: "missing.part" })).toBeUndefined();
  });

  test("lists the registered part ids", () => {
    expect(validator.typeIds()).toEqual(["smtp.smtp"]);
  });
});
