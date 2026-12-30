import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  createMockLogger,
  createMockRpcContext,
} from "@checkstack/test-utils-backend";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";
import { createRouter } from "./router";
import { createAnomalyConfigWriter } from "./config-writes";
import {
  buildHealthcheckAnomalyExtension,
  buildSystemAnomalyExtension,
} from "./anomaly-gitops-kinds";

/**
 * Parity: the GitOps `Healthcheck.anomaly` / `System.anomaly` extensions and
 * the RPC router's `updateAnomalyConfig` / `updateAnomalyAssignmentConfig`
 * MUST write detection settings with the same side effects. The GitOps path
 * used to skip the cache invalidation, so the anomaly feed and baselines kept
 * serving pre-change data until the TTL ran out. Both paths run against the
 * same fakes; the recorded effects are compared.
 */

const CONFIG_ID = "00000000-0000-4000-8000-0000000000c1";
const SYSTEM_ID = "00000000-0000-4000-8000-0000000000a1";

type Effect =
  | { kind: "write.template"; configurationId: string; config: unknown }
  | {
      kind: "write.assignment";
      systemId: string;
      configurationId: string;
      config: unknown;
    }
  | { kind: "invalidate.anomalies" }
  | { kind: "invalidate.baselines" }
  | { kind: "signal"; id: string };

function world() {
  const effects: Effect[] = [];
  const service = {
    getAnomalyConfig: async () => undefined,
    listOverriddenConfigurationIds: async () => [CONFIG_ID],
    updateAnomalyConfig: async (configurationId: string, config: unknown) => {
      effects.push({ kind: "write.template", configurationId, config });
      return { version: 1, data: config };
    },
    updateAnomalyAssignmentConfig: async (
      systemId: string,
      configurationId: string,
      config: unknown,
    ) => {
      effects.push({ kind: "write.assignment", systemId, configurationId, config });
      return { version: 1, data: config };
    },
  } as unknown as AnomalyService;
  const cache = {
    invalidateAnomalies: async () => {
      effects.push({ kind: "invalidate.anomalies" });
      return 0;
    },
    invalidateBaselines: async () => {
      effects.push({ kind: "invalidate.baselines" });
      return 0;
    },
  } as unknown as AnomalyRouterCache;
  const broadcast = async <T,>({
    signal,
  }: {
    signal: { id: string };
    payload: T;
  }) => {
    effects.push({ kind: "signal", id: signal.id });
  };
  const configWriter = createAnomalyConfigWriter({
    service,
    cache,
    logger: createMockLogger(),
    signalService: { broadcast },
  });
  const router = createRouter(service, createMockLogger(), cache, {
    configWriter,
  });
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
    broadcastSignal: broadcast,
  });
  const reconcileContext = {
    logger: createMockLogger(),
    resolveEntityRef: async () => CONFIG_ID,
    resolveSecretsBySchema: async ({ value }: { value: unknown }) => ({
      resolved: value,
      warnings: [],
    }),
  } as unknown as ReconcileContext;
  const healthcheck = buildHealthcheckAnomalyExtension({
    getConfigWriter: () => configWriter,
  });
  const system = buildSystemAnomalyExtension({
    getConfigWriter: () => configWriter,
  });
  return { effects, router, context, reconcileContext, healthcheck, system };
}

describe("Anomaly settings: GitOps and RPC writes have the same side effects", () => {
  it("Healthcheck.anomaly vs updateAnomalyConfig", async () => {
    const config = {
      enabled: false,
      baselineWindow: "14d",
      notify: false,
      fieldOverrides: {},
    };

    const rpc = world();
    await call(
      rpc.router.updateAnomalyConfig,
      { configurationId: CONFIG_ID, config },
      { context: rpc.context },
    );

    const gitops = world();
    await gitops.healthcheck.reconcile({
      entity: {} as never,
      extensionSpec: config,
      entityId: CONFIG_ID,
      context: gitops.reconcileContext,
    });

    expect(gitops.effects).toEqual(rpc.effects);
    expect(gitops.effects.map((effect) => effect.kind)).toEqual([
      "write.template",
      "invalidate.anomalies",
      "invalidate.baselines",
    ]);
  });

  it("System.anomaly vs updateAnomalyAssignmentConfig", async () => {
    const overrides = { enabled: true, baselineWindow: "3d" };

    const rpc = world();
    await call(
      rpc.router.updateAnomalyAssignmentConfig,
      { systemId: SYSTEM_ID, configurationId: CONFIG_ID, config: overrides },
      { context: rpc.context },
    );

    const gitops = world();
    await gitops.system.reconcile({
      entity: {} as never,
      extensionSpec: [
        { healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "api" }, ...overrides },
      ],
      entityId: SYSTEM_ID,
      context: gitops.reconcileContext,
    });

    expect(gitops.effects).toEqual(rpc.effects);
    expect(gitops.effects.map((effect) => effect.kind)).toEqual([
      "write.assignment",
      "invalidate.anomalies",
      "invalidate.baselines",
    ]);
  });
});
