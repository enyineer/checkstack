import { describe, expect, it } from "bun:test";
import { coreHooks } from "./hooks";
import { emitResourceLifecycle } from "./resource-lifecycle";
import type { EmitHookFn } from "./rpc";

function recorder() {
  const calls: { id: string; payload: unknown }[] = [];
  const emitHook: EmitHookFn = async ({ hook, payload }) => {
    calls.push({ id: hook.id, payload });
  };
  return { calls, emitHook };
}

describe("emitResourceLifecycle", () => {
  it("emits created / updated / deleted on the matching core hook", async () => {
    const { calls, emitHook } = recorder();
    for (const event of ["created", "updated", "deleted"] as const) {
      await emitResourceLifecycle({
        emitHook,
        event,
        resourceType: "catalog.system",
        ids: ["a"],
      });
    }
    expect(calls.map((c) => c.id)).toEqual([
      "core.resource.created",
      "core.resource.updated",
      "core.resource.deleted",
    ]);
    expect(calls[0]!.payload).toEqual({ resourceType: "catalog.system", ids: ["a"] });
  });

  it("carries changedFields on updated only", async () => {
    const { calls, emitHook } = recorder();
    await emitResourceLifecycle({
      emitHook,
      event: "updated",
      resourceType: "catalog.system",
      ids: ["a"],
      changedFields: ["name", "name", "description"],
    });
    await emitResourceLifecycle({
      emitHook,
      event: "created",
      resourceType: "catalog.system",
      ids: ["a"],
      changedFields: ["name"],
    });
    expect(calls[0]!.payload).toEqual({
      resourceType: "catalog.system",
      ids: ["a"],
      changedFields: ["name", "description"],
    });
    expect(calls[1]!.payload).toEqual({ resourceType: "catalog.system", ids: ["a"] });
  });

  it("is a no-op for an empty id list and collapses duplicates", async () => {
    const { calls, emitHook } = recorder();
    await emitResourceLifecycle({ emitHook, event: "deleted", resourceType: "a.b", ids: [] });
    expect(calls).toHaveLength(0);
    await emitResourceLifecycle({
      emitHook,
      event: "deleted",
      resourceType: "a.b",
      ids: ["x", "x", "y"],
    });
    expect(calls[0]!.payload).toEqual({ resourceType: "a.b", ids: ["x", "y"] });
  });

  it("splits a batch over 1000 ids into valid deliveries", async () => {
    const { calls, emitHook } = recorder();
    const ids = Array.from({ length: 2500 }, (_, i) => `id-${i}`);
    await emitResourceLifecycle({ emitHook, event: "deleted", resourceType: "a.b", ids });
    expect(calls.map((c) => (c.payload as { ids: string[] }).ids.length)).toEqual([1000, 1000, 500]);
    for (const call of calls) {
      expect(coreHooks.resourceDeleted.payload.safeParse(call.payload).success).toBe(true);
    }
  });

  it("rejects an unqualified resource type at the hook schema", () => {
    expect(
      coreHooks.resourceCreated.payload.safeParse({ resourceType: "system", ids: ["a"] }).success,
    ).toBe(false);
  });

  it("declares versioned, described lifecycle hooks", () => {
    for (const hook of [coreHooks.resourceCreated, coreHooks.resourceUpdated, coreHooks.resourceDeleted]) {
      expect(hook.version).toBe(1);
      // Durable, at-least-once: a listener keeping derived state must not drift.
      expect(hook.bestEffort).toBe(false);
      expect(hook.description).toBeTruthy();
    }
    expect(coreHooks.resourceUpdated.payload.safeParse({
      resourceType: "a.b", ids: ["x"], changedFields: ["name"],
    }).success).toBe(true);
  });
});
