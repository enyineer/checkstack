import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { AnyContractRouter } from "@orpc/contract";
import { validateContractInputBounds } from "./plugin-loader";

function contractOf({ input }: { input: z.ZodType }): AnyContractRouter {
  return {
    doIt: { "~orpc": { inputSchema: input } },
  } as unknown as AnyContractRouter;
}

describe("validateContractInputBounds", () => {
  it("passes a bounded contract", () => {
    const errors: string[] = [];
    validateContractInputBounds({
      pluginId: "demo",
      contract: contractOf({ input: z.object({ name: z.string().max(10) }) }),
      validationErrors: errors,
    });
    expect(errors).toEqual([]);
  });

  it("reports every unbounded input with the plugin and procedure", () => {
    const errors: string[] = [];
    validateContractInputBounds({
      pluginId: "demo",
      contract: contractOf({
        input: z.object({ name: z.string(), ids: z.array(z.string().max(5)) }),
      }),
      validationErrors: errors,
    });
    expect(errors).toEqual([
      "Plugin 'demo' procedure 'doIt' input is unbounded: name: string without .max()",
      "Plugin 'demo' procedure 'doIt' input is unbounded: ids: array without .max()",
    ]);
  });

  it("skips the audit in production", () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const errors: string[] = [];
      validateContractInputBounds({
        pluginId: "demo",
        contract: contractOf({ input: z.object({ name: z.string() }) }),
        validationErrors: errors,
      });
      expect(errors).toEqual([]);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
