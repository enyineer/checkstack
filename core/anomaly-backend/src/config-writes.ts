import {
  anomalyContract,
  type AnomalySettings,
  type PartialAnomalySettings,
} from "@checkstack/anomaly-common";
import {
  runDeclaredProcedureEffects,
  type WriteCaller,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

export interface AnomalyConfigWriterDeps {
  service: Pick<
    AnomalyService,
    | "updateAnomalyConfig"
    | "updateAnomalyAssignmentConfig"
    | "listOverriddenConfigurationIds"
  >;
  cache: Pick<AnomalyRouterCache, "invalidateAnomalies" | "invalidateBaselines">;
  logger: Logger;
  /**
   * Broadcasts the procedures' declared signals for an `"internal"` caller.
   * Optional: the anomaly config procedures declare none today.
   */
  signalService?: Pick<SignalService, "broadcast">;
  /**
   * End the open anomalies of values the new settings do not watch anymore.
   * Best effort: the settings are saved, and the hourly analyzer does it again.
   */
  settleOpenAnomalies?: (args: { configurationId: string; systemId?: string }) => Promise<unknown>;
}

/**
 * The ONE write path for anomaly detection settings. The RPC router
 * (`updateAnomalyConfig` / `updateAnomalyAssignmentConfig`) and the GitOps
 * `Healthcheck.anomaly` / `System.anomaly` extensions both call it, so every
 * side effect (validation through the versioned config, dropping the cached
 * anomaly and baseline lists, any declared procedure effect) happens the same
 * way whoever writes.
 */
export function createAnomalyConfigWriter(deps: AnomalyConfigWriterDeps) {
  const { service, cache, logger, signalService } = deps;

  const settle = async (args: { configurationId: string; systemId?: string }): Promise<void> => {
    try {
      await deps.settleOpenAnomalies?.(args);
    } catch (error) {
      logger.warn("Anomaly settings saved, but closing anomalies nobody watches failed", error);
    }
  };

  const afterWrite = async ({
    caller,
    procedure,
    input,
    output,
  }: {
    caller: WriteCaller;
    procedure: Parameters<typeof runDeclaredProcedureEffects>[0]["procedure"];
    input: unknown;
    output: unknown;
  }): Promise<void> => {
    // Config updates can change which fields are flagged; drop both
    // anomaly-list and baseline-list caches before returning so any
    // immediate refetch sees fresh state.
    await Promise.all([cache.invalidateAnomalies(), cache.invalidateBaselines()]);
    if (caller === "rpc") return;
    await runDeclaredProcedureEffects({
      procedure,
      input,
      output,
      broadcast: signalService
        ? ({ signal, payload }) => signalService.broadcast({ signal, payload })
        : undefined,
      auth: undefined,
      logger,
    });
  };

  return {
    /** Replace the template-level settings of a health check. */
    async updateTemplateConfig({
      configurationId,
      config,
      caller,
    }: {
      configurationId: string;
      config: AnomalySettings;
      caller: WriteCaller;
    }) {
      const result = await service.updateAnomalyConfig(configurationId, config);
      await settle({ configurationId });
      await afterWrite({
        caller,
        procedure: anomalyContract.updateAnomalyConfig,
        input: { configurationId, config },
        output: result,
      });
      return result;
    },

    /** The checks whose settings are overridden for this system. */
    listOverriddenConfigurationIds: (args: { systemId: string }) =>
      service.listOverriddenConfigurationIds(args),

    /** Replace the per-assignment (system + health check) overrides. */
    async updateAssignmentConfig({
      systemId,
      configurationId,
      config,
      caller,
    }: {
      systemId: string;
      configurationId: string;
      config: PartialAnomalySettings;
      caller: WriteCaller;
    }) {
      const result = await service.updateAnomalyAssignmentConfig(
        systemId,
        configurationId,
        config,
      );
      await settle({ configurationId, systemId });
      await afterWrite({
        caller,
        procedure: anomalyContract.updateAnomalyAssignmentConfig,
        input: { systemId, configurationId, config },
        output: result,
      });
      return result;
    },
  };
}

export type AnomalyConfigWriter = ReturnType<typeof createAnomalyConfigWriter>;
