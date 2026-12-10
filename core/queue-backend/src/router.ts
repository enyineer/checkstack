import {
  toJsonSchema,
  ConfigService,
  SettingsService,
  implementContract,
} from "@checkstack/backend-api";
import {
  queueContract,
  queueLagThresholds,
  type QueueLagThresholds,
  type LagSeverity,
} from "@checkstack/queue-common";
import { ORPCError } from "@orpc/server";
import {
  extractErrorMessage,
  resolveOptionalText,
  resolveText,
} from "@checkstack/common";

const os = implementContract(queueContract);

/**
 * Calculate lag severity based on pending count and thresholds
 */
function calculateSeverity(
  pending: number,
  thresholds: QueueLagThresholds
): LagSeverity {
  if (pending >= thresholds.criticalThreshold) {
    return "critical";
  }
  if (pending >= thresholds.warningThreshold) {
    return "warning";
  }
  return "none";
}

export const createQueueRouter = ({
  configService,
  settings,
}: {
  configService: ConfigService;
  settings: SettingsService;
}) => {
  return os.router({
    getPlugins: os.getPlugins.handler(async ({ context }) => {
      const plugins = context.queueManager.getPlugins().map((p) => ({
        id: p.id,
        displayName: resolveText(p.label),
        description: resolveOptionalText(p.description),
        configVersion: p.config.version,
        configSchema: toJsonSchema(p.config.schema),
      }));
      return plugins;
    }),

    getConfiguration: os.getConfiguration.handler(async ({ context }) => {
      const activePluginId = context.queueManager.getActivePlugin();
      const plugin = context.queueManager.getPlugin(activePluginId);

      if (!plugin) {
        throw new Error("Active queue plugin not found");
      }

      // Get redacted config from ConfigService using plugin's schema
      const config = await configService.getRedacted({
        id: activePluginId,
        config: plugin.config,
      });

      return {
        pluginId: activePluginId,
        config: config || {},
      };
    }),

    updateConfiguration: os.updateConfiguration.handler(
      async ({ input, context }) => {
        const { pluginId, config } = input;
        try {
          await context.queueManager.setActiveBackend(pluginId, config);
        } catch (error) {
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: extractErrorMessage(error),
          });
        }
        context.logger.info(
          `Queue configuration updated to plugin: ${pluginId}`
        );
        return {
          pluginId,
          config,
        };
      }
    ),

    getStats: os.getStats.handler(async ({ context }) => {
      const stats = await context.queueManager.getAggregatedStats();
      return stats;
    }),

    getLagStatus: os.getLagStatus.handler(async ({ context }) => {
      const stats = await context.queueManager.getAggregatedStats();

      // Load thresholds from config
      const thresholds =
        await settings.get(queueLagThresholds);

      const severity = calculateSeverity(stats.pending, thresholds);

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
          name: s.name,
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
        // Validate that warning < critical
        if (input.warningThreshold >= input.criticalThreshold) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Warning threshold must be less than critical threshold",
          });
        }

        await settings.set(queueLagThresholds, input);

        context.logger.info(
          `Queue lag thresholds updated: warning=${input.warningThreshold}, critical=${input.criticalThreshold}`
        );

        return input;
      }
    ),
  });
};
