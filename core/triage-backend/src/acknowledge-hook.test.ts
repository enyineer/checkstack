import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { triageHooks } from "@checkstack/triage-common";
import { createTriageRouter } from "./router";
import type { TriageService } from "./service";

/** The acknowledge hook: once per acknowledge, after it is stored, never fatal. */

const stored = {
  byUserId: "u1",
  byName: "Ada",
  at: "2026-12-09T00:00:00.000Z",
  note: null,
};

function build({ emitHook }: { emitHook: ReturnType<typeof mock> }) {
  const acknowledge = mock(async () => stored);
  const router = createTriageRouter({
    service: { acknowledge } as unknown as TriageService,
    wallLinks: {} as never,
    probes: {} as never,
    resolveCreatorView: async () => ({}) as never,
    homePreferences: {} as never,
  });
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "triage" }),
    user: { type: "user", id: "u1", name: "Ada", accessRules: ["*"] },
    emitHook: emitHook as never,
  });
  return { router, context, acknowledge };
}

describe("triage.acknowledgeSystem hook", () => {
  it("emits systemAcknowledged once, after the acknowledgement is stored", async () => {
    const order: string[] = [];
    const emitHook = mock(async () => {
      order.push("emit");
    });
    const { router, context, acknowledge } = build({ emitHook });
    acknowledge.mockImplementation(async () => {
      order.push("store");
      return stored;
    });
    await call(router.acknowledgeSystem, { systemId: "s1" }, { context });
    expect(order).toEqual(["store", "emit"]);
    expect(emitHook).toHaveBeenCalledTimes(1);
    expect(emitHook).toHaveBeenCalledWith({
      hook: triageHooks.systemAcknowledged,
      payload: {
        systemId: "s1",
        userId: "u1",
        userName: "Ada",
        acknowledgedAt: "2026-12-09T00:00:00.000Z",
        source: "home",
      },
    });
  });

  it("tells an answer to one alert apart from an acknowledgement on Home", async () => {
    const emitHook = mock(async () => {});
    const { router, context } = build({ emitHook });
    await call(
      router.acknowledgeSystem,
      { systemId: "s1", source: "alert" },
      { context },
    );
    expect(emitHook).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ source: "alert" }),
      }),
    );
  });

  it("a failing emit does not fail the acknowledge", async () => {
    const emitHook = mock(async () => {
      throw new Error("bus down");
    });
    const { router, context } = build({ emitHook });
    const result = await call(
      router.acknowledgeSystem,
      { systemId: "s1" },
      { context },
    );
    expect(result.acknowledgement.byName).toBe("Ada");
    expect(emitHook).toHaveBeenCalledTimes(1);
  });
});
