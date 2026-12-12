import { describe, expect, it } from "bun:test";
import type { JsonSchema } from "@checkstack/ui";
import { moreOptionsState } from "./more-options.logic";

const strategySchema: JsonSchema = {
  type: "object",
  properties: {
    timeout: { type: "number", title: "Check timeout", default: 10_000 },
  },
  required: ["timeout"],
};
const requestSchema: JsonSchema = {
  type: "object",
  properties: {
    url: { type: "string", title: "URL", minLength: 1 },
    method: { type: "string", title: "Method", default: "GET" },
    timeout: { type: "number", title: "Request timeout", default: 5000, minimum: 1 },
  },
  required: ["url", "method", "timeout"],
};

describe("moreOptionsState", () => {
  it("collects the strategy's and the items' non-essential fields in one place", () => {
    const state = moreOptionsState({
      forms: [
        { schema: strategySchema, values: { timeout: 10_000 } },
        { schema: requestSchema, values: { url: "", method: "GET", timeout: 5000 } },
      ],
    });
    expect(state).toEqual({ visible: true, changed: [] });
  });

  it("names changed values so it can open by itself", () => {
    const state = moreOptionsState({
      forms: [
        { schema: strategySchema, values: { timeout: 30_000 } },
        { schema: requestSchema, values: { url: "https://x", method: "POST", timeout: 5000 } },
      ],
    });
    expect(state.changed).toEqual(["Check timeout", "Method"]);
  });

  it("is hidden when no form has a non-essential field", () => {
    const onlyUrl: JsonSchema = { type: "object", properties: { url: { type: "string" } }, required: ["url"] };
    expect(moreOptionsState({ forms: [{ schema: onlyUrl, values: {} }, { schema: undefined, values: {} }] }).visible).toBe(
      false,
    );
  });
});
