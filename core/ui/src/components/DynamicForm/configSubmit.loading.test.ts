import { describe, expect, it } from "bun:test";
import { prepareConfigSubmit } from "./configSubmit.logic";
import { loadAjv, resetAjvForTest } from "./ajv-loader";
import type { JsonSchema } from "./types";

const schema = {
  type: "object",
  properties: { token: { type: "string", minLength: 1 } },
  required: ["token"],
} as JsonSchema;

describe("prepareConfigSubmit while the validator loads", () => {
  it("blocks (never reports valid) before Ajv is ready, then validates", async () => {
    // Another test file in the shared process may have loaded Ajv already.
    resetAjvForTest();
    const early = prepareConfigSubmit({ schema, value: {} });
    expect(early.ok).toBe(false);
    expect("loading" in early && early.loading).toBe(true);
    await loadAjv();
    const late = prepareConfigSubmit({ schema, value: {} });
    expect(late.ok).toBe(false);
    expect("loading" in late).toBe(false);
    expect(prepareConfigSubmit({ schema, value: { token: "x" } }).ok).toBe(true);
  });
});
