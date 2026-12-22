import {
  notFound,
  readConfigView,
  toJsonSchema,
  ConfigService,
  implementContract,
} from "@checkstack/backend-api";
import { cacheContract } from "@checkstack/cache-common";
import { ORPCError } from "@orpc/server";
import { extractErrorMessage, toRegistryMetaDto } from "@checkstack/common";

const os = implementContract(cacheContract);

export const createCacheRouter = (configService: ConfigService) => {
  return os.router({
    getPlugins: os.getPlugins.handler(async ({ context }) => {
      const plugins = context.cacheManager.getPlugins().map((p) => ({
        ...toRegistryMetaDto({ definition: p }),
        capabilities: p.capabilities,
        isDefault: p.isDefault === true,
        configVersion: p.config.version,
        configSchema: toJsonSchema(p.config.schema),
      }));
      return plugins;
    }),

    getConfiguration: os.getConfiguration.handler(async ({ context }) => {
      const state = context.cacheManager.getActiveState();
      const activePluginId = context.cacheManager.getActivePlugin();
      const plugin = context.cacheManager.getPlugin(activePluginId);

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
              : "The active cache backend is not installed.",
        };
      }

      const shown = await readConfigView({
        configService,
        id: activePluginId,
        config: plugin.config,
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
        try {
          await context.cacheManager.setActiveBackend({ pluginId, config });
        } catch (error) {
          // A refusal that names the field to fix reaches the form as it is.
          if (error instanceof ORPCError) throw error;
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: extractErrorMessage(error),
          });
        }
        context.logger.info(
          `Cache configuration updated to plugin: ${pluginId}`,
        );
        const plugin = context.cacheManager.getPlugin(pluginId);
        // Never echo the submitted config: it carries the typed secrets.
        return {
          pluginId,
          ...(plugin
            ? await readConfigView({
                configService,
                id: pluginId,
                config: plugin.config,
              })
            : { config: {}, storedSecretFields: [] }),
          status: "active" as const,
        };
      },
    ),

    testConnection: os.testConnection.handler(async ({ input, context }) => {
      if (!context.cacheManager.getPlugin(input.pluginId)) {
        throw notFound({ what: "cache plugin", id: input.pluginId });
      }
      try {
        return await context.cacheManager.testBackend({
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

    getRuntimeStats: os.getRuntimeStats.handler(async ({ context }) => {
      const pluginId = context.cacheManager.getActivePlugin();
      const plugin = context.cacheManager.getPlugin(pluginId);
      const provider = context.cacheManager.getProvider();
      // Whether the backend reports stats is DECLARED (`capabilities.stats`),
      // never inferred from a method being present.
      const stats =
        plugin?.capabilities.stats === true && provider.getStats
          ? await provider.getStats()
          : {
              keyCount: null,
              sizeBytes: null,
              hits: null,
              misses: null,
              scope: "instance" as const,
            };
      return { pluginId, ...stats };
    }),

    listEntries: os.listEntries.handler(async ({ input, context }) => {
      const plugin = context.cacheManager.getPlugin(
        context.cacheManager.getActivePlugin(),
      );
      const provider = context.cacheManager.getProvider();
      if (plugin?.capabilities.listEntries !== true || !provider.listEntries) {
        return { supported: false, items: [], total: 0, hasMore: false };
      }
      const result = await provider.listEntries(input);
      return {
        supported: true,
        items: result.items,
        total: result.total,
        hasMore: result.hasMore,
      };
    }),
  });
};
