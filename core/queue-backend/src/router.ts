import {
  notFound,
  SettingsService,
  implementContract,
} from "@checkstack/backend-api";
import {
  queueContract,
  queueLagThresholds,
} from "@checkstack/queue-common";
import { ORPCError } from "@orpc/server";
import {
  extractErrorMessage,
  toRegistryMetaDto,
  mergePartialUpdate,
  toJsonSchema,
} from "@checkstack/common";

import { calculateLagSeverity } from "./problems";

const os = implementContract(queueContract);

export const createQueueRouter = ({
  settings,
}: {
  settings: SettingsService;
}) => {
  return os.router({
    getPlugins: os.getPlugins.handler(async ({ context }) => {
      const plugins = context.queueManager.getPlugins().map((p) => ({
        ...toRegistryMetaDto({ definition: p }),
        capabilities: p.capabilities,
        isDefault: p.isDefault === true,
        configVersion: p.config.version,
        configSchema: toJsonSchema(p.config.schema),
      }));
      return plugins;
    }),

    getConfiguration: os.getConfiguration.handler(async ({ context }) => {
      const state = context.queueManager.getActiveState();
      const activePluginId = context.queueManager.getActivePlugin();
      const plugin = context.queueManager.getPlugin(activePluginId);

      if (!plugin) {
        // The active backend's plugin is not installed: say so (the page shows
        // it as an error) instead of failing the whole page.
        return {
          pluginId: activePluginId,
          config: {},
          storedSecretFields: [],
          status: "unavailable" as const,
          unavailableReason:
            state.status === "unavailable"
              ? state.reason
              : "The active queue backend is not installed.",
        };
      }

      const shown = await context.queueManager.getConfigView({
        pluginId: activePluginId,
      });

      return {
        pluginId: activePluginId,
        ...shown,
        status: state.status,
        ...(state.status === "unavailable"
          ? { unavailableReason: state.reason }
          : {}),
      };
    }),

    updateConfiguration: os.updateConfiguration.handler(
      async ({ input, context }) => {
        const { pluginId, config } = input;
        let warnings: string[];
        try {
          ({ warnings } = await context.queueManager.setActiveBackend({
            pluginId,
            config,
          }));
        } catch (error) {
          // A refusal that names the field to fix reaches the form as it is.
          if (error instanceof ORPCError) throw error;
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: extractErrorMessage(error),
          });
        }
        context.logger.info(
          `Queue configuration updated to plugin: ${pluginId}`
        );
        const plugin = context.queueManager.getPlugin(pluginId);
        // Never echo the submitted config: it carries the typed secrets.
        return {
          pluginId,
          ...(plugin
            ? await context.queueManager.getConfigView({ pluginId })
            : { config: {}, storedSecretFields: [] }),
          status: "active" as const,
          ...(warnings.length > 0 ? { warnings } : {}),
        };
      }
    ),

    testConnection: os.testConnection.handler(async ({ input, context }) => {
      if (!context.queueManager.getPlugin(input.pluginId)) {
        throw notFound({ what: "queue plugin", id: input.pluginId });
      }
      try {
        return await context.queueManager.testBackend({
          pluginId: input.pluginId,
          config: input.config,
        });
      } catch (error) {
        if (error instanceof ORPCError) throw error;
        // A config that fails the backend's schema cannot be tested at all.
        throw new ORPCError("BAD_REQUEST", {
          message: extractErrorMessage(error),
        });
      }
    }),

    getStats: os.getStats.handler(async ({ context }) => {
      const [stats, skipped] = await Promise.all([
        context.queueManager.getAggregatedStats(),
        context.queueManager.listSkippedJobs(),
      ]);
      return { ...stats, skipped };
    }),

    getLagStatus: os.getLagStatus.handler(async ({ context }) => {
      const stats = await context.queueManager.getAggregatedStats();

      // Load thresholds from config
      const thresholds =
        await settings.get(queueLagThresholds);

      const severity = calculateLagSeverity({ pending: stats.pending, thresholds });

      return {
        pending: stats.pending,
        severity,
        thresholds,
      };
    }),

    listJobs: os.listJobs.handler(async ({ input, context }) => {
      const result = await context.queueManager.listJobs(input);
      return {
        items: result.items.map((s) => ({
          id: s.id,
          label: s.label,
          name: s.name,
          consumerGroup: s.consumerGroup,
          state: s.state,
          enqueuedAt: s.enqueuedAt,
          startedAt: s.startedAt,
          finishedAt: s.finishedAt,
          attempts: s.attempts,
          failedReason: s.failedReason,
          nextRunAt: s.nextRunAt,
          recurring: s.recurring,
        })),
        total: result.total,
        hasMore: result.hasMore,
      };
    }),

    updateLagThresholds: os.updateLagThresholds.handler(
      async ({ input, context }) => {
        const next = mergePartialUpdate({
          schema: queueLagThresholds.schema,
          current: await settings.get(queueLagThresholds),
          update: input,
        });
        if (next.warningThreshold >= next.criticalThreshold) {
          throw new ORPCError("BAD_REQUEST", {
            message: "The warning number must be lower than the critical number.",
          });
        }

        await settings.set({ def: queueLagThresholds, value: next });

        context.logger.info(
          `Queue lag thresholds updated: warning=${next.warningThreshold}, critical=${next.criticalThreshold}`
        );

        return next;
      }
    ),
  });
};
