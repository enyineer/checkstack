import { mergePartialUpdate } from "@checkstack/common";
import { AnomalySettingsSchema, anomalyContract } from "@checkstack/anomaly-common";
import type { AnomalyService } from "./service";
import {
  type Logger,
  type RealUser,
  type RpcContext,
  filterReadableObjectIds,
  implementContract,
} from "@checkstack/backend-api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";
import type { AnomalyRouterCache } from "./router-cache";
import {
  createAnomalyConfigWriter,
  type AnomalyConfigWriter,
} from "./config-writes";
import {
  assertAnomalySystemReadable,
  resolveAnomalyRuleSystemScope,
  resolveAnomalySystemScope,
} from "./read-access";

export interface AnomalyRouterHooks {
  /**
   * Called after an anomaly was suppressed or un-suppressed (no state
   * transition signal covers it). A failure is logged, never thrown.
   */
  onSuppressionChanged?: (args: {
    systemId: string;
    anomalyId: string;
    suppressed: boolean;
  }) => Promise<void>;
  /**
   * The shared write path for detection settings (also used by the GitOps
   * anomaly extensions). Defaults to one built from the same service and
   * cache, which runs the identical code.
   */
  configWriter?: AnomalyConfigWriter;
}

export function createRouter(
  service: AnomalyService,
  logger: Logger,
  cache: AnomalyRouterCache,
  hooks: AnomalyRouterHooks = {},
) {
  const configWriter =
    hooks.configWriter ??
    createAnomalyConfigWriter({ service, cache, logger });
  const announceSuppression = async (args: {
    systemId: string;
    anomalyId: string;
    suppressed: boolean;
  }): Promise<void> => {
    try {
      await hooks.onSuppressionChanged?.(args);
    } catch (error) {
      logger.warn("Failed to announce anomaly suppression change", { error });
    }
  };
  /** Readable-system scope of a feed read (see `read-access.ts`). */
  const scopeFor = ({
    context,
    requested,
  }: {
    context: Pick<RpcContext, "user" | "auth">;
    requested: string[] | undefined;
  }) =>
    resolveAnomalySystemScope({
      user: context.user,
      auth: context.auth,
      requested,
      listAllSystemIds: () => service.listAnomalySystemIds(),
    });

  const os = implementContract(anomalyContract);

  return os.router({
    getAnomalies: os.getAnomalies.handler(
      async ({ input, context }) => {
        logger.debug("Fetching anomalies", { input });
        // The cached rows are caller-independent; the readable-system scope is
        // part of the cache key (and `undefined` for callers who can read all).
        const query = input ?? {};
        let systemIds: string[] | undefined;
        if (query.systemId) {
          await assertAnomalySystemReadable({
            user: context.user,
            auth: context.auth,
            systemId: query.systemId,
          });
        } else {
          systemIds = await scopeFor({ context, requested: undefined });
        }
        return cache.wrapAnomalies(
          systemIds === undefined ? query : { ...query, systemIds },
          () => service.getAnomalies({ ...query, systemIds }),
        );
      }
    ),

    listAnomaliesPage: os.listAnomaliesPage.handler(
      async ({ input, context }) => {
        const systemIds = await scopeFor({
          context,
          requested: input.systemIds,
        });
        const scoped = systemIds === undefined ? input : { ...input, systemIds };
        // `proc` keeps the key apart from `getAnomalies` entries with the same
        // filters; the shared `anomalies:` prefix means every detector write
        // invalidates these pages too.
        return cache.wrapAnomalies({ proc: "page", ...scoped }, () =>
          service.listAnomaliesPage(scoped),
        );
      },
    ),

    getAnomalyCounts: os.getAnomalyCounts.handler(async ({ input, context }) => {
      const systemIds = await scopeFor({
        context,
        requested: input?.systemIds,
      });
      return cache.wrapAnomalies({ proc: "counts", systemIds }, () =>
        service.getAnomalyCounts({ systemIds }),
      );
    }),

    listAnomalyRules: os.listAnomalyRules.handler(async ({ context }) =>
      // Not cached: config writes are rare and the read is three small
      // set-based queries; the parent-scope post-filter runs per caller.
      ({
        rules: await service.listAnomalyRules({
          // Exceptions and open counts only for systems the caller can read.
          readableSystems: (systemIds) =>
            resolveAnomalyRuleSystemScope({
              user: context.user,
              auth: context.auth,
              systemIds,
            }),
        }),
      }),
    ),

    getAnomalyBaselines: os.getAnomalyBaselines.handler(
      async ({ input, context }) => {
        logger.debug("Fetching anomaly baselines", { input });
        await assertAnomalySystemReadable({
          user: context.user,
          auth: context.auth,
          systemId: input.systemId,
        });
        return cache.wrapBaselines(input, () =>
          service.getAnomalyBaselines(input),
        );
      }
    ),

    getAnomalyConfig: os.getAnomalyConfig.handler(
      async ({ input }) => {
        return await service.getAnomalyConfig(input.configurationId);
      }
    ),

    updateAnomalyConfig: os.updateAnomalyConfig.handler(
      async ({ input }) => {
        const stored = await service.getAnomalyConfig(input.configurationId);
        return configWriter.updateTemplateConfig({
          configurationId: input.configurationId,
          config: AnomalySettingsSchema.parse(
            mergePartialUpdate({
              schema: AnomalySettingsSchema,
              current: stored?.data ?? {},
              update: input.config,
            }),
          ),
          caller: "rpc",
        });
      },
    ),

    getAnomalyAssignmentConfig: os.getAnomalyAssignmentConfig.handler(
      async ({ input, context }) => {
        // The parent gate authorized the SYSTEM; the override belongs to a
        // health check that may be team-private. A caller who cannot read the
        // check sees no override (the same answer as "uses the defaults").
        const readable = await filterReadableObjectIds({
          user: context.user,
          auth: context.auth,
          objectType: healthCheckResourceTypes.configuration,
          rule: healthCheckAccess.configuration.read,
          ids: [input.configurationId],
        });
        if (!readable.has(input.configurationId)) return null;
        const result = await service.getAnomalyAssignmentConfig(input.systemId, input.configurationId);
        return result ?? null;
      }
    ),

    updateAnomalyAssignmentConfig: os.updateAnomalyAssignmentConfig.handler(
      async ({ input }) =>
        configWriter.updateAssignmentConfig({
          systemId: input.systemId,
          configurationId: input.configurationId,
          config: input.config,
          caller: "rpc",
        }),
    ),

    suppressAnomaly: os.suppressAnomaly.handler(
      async ({ input }) => {
        const success = await service.suppressAnomaly({
          anomalyId: input.anomalyId,
          systemId: input.systemId,
        });
        await cache.invalidateAnomalies();
        if (success) {
          await announceSuppression({
            systemId: input.systemId,
            anomalyId: input.anomalyId,
            suppressed: true,
          });
        }
        return { success };
      },
    ),

    unsuppressAnomaly: os.unsuppressAnomaly.handler(
      async ({ input }) => {
        const success = await service.unsuppressAnomaly({
          anomalyId: input.anomalyId,
          systemId: input.systemId,
        });
        await cache.invalidateAnomalies();
        if (success) {
          await announceSuppression({
            systemId: input.systemId,
            anomalyId: input.anomalyId,
            suppressed: false,
          });
        }
        return { success };
      },
    ),

    listAnomalyNotificationMutes: os.listAnomalyNotificationMutes.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        return service.listMutes({ userId, systemId: input.systemId });
      },
    ),

    muteAnomalyNotification: os.muteAnomalyNotification.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        await service.addMute({
          userId,
          systemId: input.systemId,
          fieldPath: input.fieldPath,
        });
        return { success: true };
      },
    ),

    unmuteAnomalyNotification: os.unmuteAnomalyNotification.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        await service.removeMute({
          userId,
          systemId: input.systemId,
          fieldPath: input.fieldPath,
        });
        return { success: true };
      },
    ),
  });
}
