import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

/**
 * Suppressing or un-suppressing an anomaly changes the active feed without a
 * state transition, so the router announces it (triage + the system hub).
 */

function build({ success, announce }: { success: boolean; announce: () => Promise<void> }) {
  const suppressAnomaly = mock(async () => success);
  const unsuppressAnomaly = mock(async () => success);
  const onSuppressionChanged = mock(announce);
  const router = createRouter(
    { suppressAnomaly, unsuppressAnomaly } as unknown as AnomalyService,
    createMockRpcContext().logger,
    { invalidateAnomalies: async () => {} } as unknown as AnomalyRouterCache,
    { onSuppressionChanged },
  );
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
    user: { type: "service", pluginId: "test" },
  });
  return { router, context, onSuppressionChanged };
}

describe("anomaly router suppression announcements", () => {
  it("announces the system after a suppress", async () => {
    const { router, context, onSuppressionChanged } = build({
      success: true,
      announce: async () => {},
    });
    const result = await call(
      router.suppressAnomaly,
      { systemId: "sys-1", anomalyId: "a-1" },
      { context },
    );
    expect(result).toEqual({ success: true });
    expect(onSuppressionChanged).toHaveBeenCalledWith({ systemId: "sys-1", anomalyId: "a-1", suppressed: true });
  });

  it("announces the system after an un-suppress", async () => {
    const { router, context, onSuppressionChanged } = build({
      success: true,
      announce: async () => {},
    });
    await call(
      router.unsuppressAnomaly,
      { systemId: "sys-2", anomalyId: "a-1" },
      { context },
    );
    expect(onSuppressionChanged).toHaveBeenCalledWith({ systemId: "sys-2", anomalyId: "a-1", suppressed: false });
  });

  it("stays silent when nothing changed", async () => {
    const { router, context, onSuppressionChanged } = build({
      success: false,
      announce: async () => {},
    });
    await call(
      router.suppressAnomaly,
      { systemId: "sys-1", anomalyId: "missing" },
      { context },
    );
    expect(onSuppressionChanged).not.toHaveBeenCalled();
  });

  it("a failing announcement never fails the request", async () => {
    const { router, context } = build({
      success: true,
      announce: async () => {
        throw new Error("bus down");
      },
    });
    const result = await call(
      router.suppressAnomaly,
      { systemId: "sys-1", anomalyId: "a-1" },
      { context },
    );
    expect(result).toEqual({ success: true });
  });
});
