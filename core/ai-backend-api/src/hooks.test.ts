import { describe, expect, it } from "bun:test";
import { aiHooks } from "./hooks";

describe("aiHooks.toolCalled", () => {
  it("is best-effort: nobody awaits it, so a queue outage is logged and not thrown", () => {
    expect(aiHooks.toolCalled.bestEffort).toBe(true);
  });
});
