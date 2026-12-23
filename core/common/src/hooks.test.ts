import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineHook } from "./hooks";

describe("defineHook", () => {
  it("keeps the id and the payload schema, and defaults to a regular hook", () => {
    const hook = defineHook({
      plugin: { pluginId: "demo" },
      id: "happened",
      payload: z.object({ id: z.string() }),
    });
    expect(hook.id).toBe("demo.happened");
    expect(hook.bestEffort).toBe(false);
    expect(hook.payload.parse({ id: "a" })).toEqual({ id: "a" });
    expect(() => hook.payload.parse({ id: 1 })).toThrow();
  });

  it("is public unless marked internal", () => {
    expect(defineHook({ plugin: { pluginId: "demo" }, id: "a.b", payload: z.object({}) }).internal).toBe(false);
    expect(
      defineHook({ plugin: { pluginId: "demo" }, id: "a.b", payload: z.object({}), internal: true }).internal,
    ).toBe(true);
  });

  it("pins the queue to the original id across renames", () => {
    expect(defineHook({ plugin: { pluginId: "a" }, id: "b.c", payload: z.object({}) }).queueId).toBe("a.b.c");
    expect(
      defineHook({ plugin: { pluginId: "a" }, id: "b.d", payload: z.object({}), legacyIds: ["a.b.old", "a.b.older"] }).queueId,
    ).toBe("a.b.old");
  });

  it("marks a best-effort hook", () => {
    const hook = defineHook({
      plugin: { pluginId: "demo" },
      id: "signal",
      payload: z.object({}),
      bestEffort: true,
    });
    expect(hook.bestEffort).toBe(true);
  });

  it("defaults to version 1 and carries an optional description and legacy ids", () => {
    const plain = defineHook({ plugin: { pluginId: "demo" }, id: "a", payload: z.object({}) });
    expect(plain.version).toBe(1);
    expect(plain.description).toBeUndefined();
    expect(plain.legacyIds).toBeUndefined();

    const renamed = defineHook({
      plugin: { pluginId: "demo" },
      id: "deleted",
      payload: z.object({}),
      version: 2,
      description: "Something was deleted.",
      legacyIds: ["demo.removed"],
    });
    expect(renamed.version).toBe(2);
    expect(renamed.description).toBe("Something was deleted.");
    expect(renamed.legacyIds).toEqual(["demo.removed"]);
  });
});
