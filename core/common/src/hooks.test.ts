import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineHook } from "./hooks";

describe("defineHook", () => {
  it("keeps the id and the payload schema, and defaults to a regular hook", () => {
    const hook = defineHook({
      id: "demo.happened",
      payload: z.object({ id: z.string() }),
    });
    expect(hook.id).toBe("demo.happened");
    expect(hook.bestEffort).toBe(false);
    expect(hook.payload.parse({ id: "a" })).toEqual({ id: "a" });
    expect(() => hook.payload.parse({ id: 1 })).toThrow();
  });

  it("marks a best-effort hook", () => {
    const hook = defineHook({
      id: "demo.signal",
      payload: z.object({}),
      bestEffort: true,
    });
    expect(hook.bestEffort).toBe(true);
  });
});
