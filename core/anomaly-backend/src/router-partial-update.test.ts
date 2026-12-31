import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

/**
 * `updateAnomalyConfig` names the settings it changes; the ones it leaves out
 * keep their stored value (they are not reset to the schema defaults).
 */
describe("updateAnomalyConfig keeps the settings it leaves out", () => {
  it("naming `enabled` keeps the stored window and notify flag", async () => {
    const written: unknown[] = [];
    const router = createRouter(
      {
        getAnomalyConfig: async () => ({
          version: 1,
          data: { enabled: true, baselineWindow: "30d", notify: false },
        }),
      } as unknown as AnomalyService,
      createMockRpcContext().logger,
      { invalidateAnomalies: async () => {} } as unknown as AnomalyRouterCache,
      {
        configWriter: {
          updateTemplateConfig: mock(async ({ config }: { config: unknown }) => {
            written.push(config);
            return { version: 1, data: config };
          }),
        } as never,
      },
    );
    await call(
      router.updateAnomalyConfig,
      { configurationId: "11111111-1111-4111-8111-111111111111", config: { enabled: false } },
      {
        context: createMockRpcContext({
          pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
          user: { type: "service", pluginId: "test" },
        }),
      },
    );
    expect(written).toEqual([{ enabled: false, baselineWindow: "30d", notify: false }]);
  });
});
