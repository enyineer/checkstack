import type {
  BackendPluginRegistry,
  ExtensionPoint,
} from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import {
  createHealthCheckRegistries,
  type CollectorRegistryStore,
  type StrategyRegistry,
} from "@checkstack/healthcheck-execution";
import type { PluginMetadata } from "@checkstack/common";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import path from "node:path";
import { discoverSatellitePlugins } from "./plugin-discovery";

interface LoaderLogger {
  info: (msg: string) => void;
  debug: (msg: string) => void;
  warn: (msg: string) => void;
}

/** The registries the loader fills, and the executor reads. */
export interface LoadedStrategies {
  healthCheckRegistry: StrategyRegistry;
  collectorRegistry: CollectorRegistryStore;
}

/**
 * Where the satellite looks for plugin packages: the monorepo's `plugins/`
 * (running from a checkout), the image's `/app/plugins`, and any directory
 * listed in `CHECKSTACK_SATELLITE_PLUGIN_DIRS` (path-delimited), so a package
 * installed anywhere loads as long as its `package.json` declares
 * `checkstack.satellite: true`.
 */
export function satellitePluginRoots({
  env = process.env,
}: {
  env?: Record<string, string | undefined>;
} = {}): string[] {
  const extra = (env.CHECKSTACK_SATELLITE_PLUGIN_DIRS ?? "")
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return [
    path.resolve(import.meta.dir, "../../../plugins"),
    "/app/plugins",
    ...extra,
  ];
}

/**
 * Discovers and loads every strategy and collector plugin that declares
 * `checkstack.satellite: true`, through the SAME extension points and registry
 * classes the platform uses, so ids are qualified and duplicates rejected the
 * same way. Returns the populated registries.
 */
export async function loadStrategies({
  logger,
  roots = satellitePluginRoots(),
}: {
  logger: LoaderLogger;
  roots?: readonly string[];
}): Promise<LoadedStrategies> {
  const { strategies, collectors, strategyPoint, collectorPoint } =
    createHealthCheckRegistries();

  const plugins = await discoverSatellitePlugins({ roots });
  if (plugins.length === 0) {
    logger.warn("No satellite plugin packages found, no strategies loaded");
  }
  logger.info(`Discovered ${plugins.length} strategy plugins`);

  for (const discovered of plugins) {
    try {
      const mod = await import(discovered.entry);
      const plugin = mod.default;
      if (!plugin?.metadata?.pluginId || !plugin?.register) {
        logger.warn(
          `Plugin ${discovered.packageName} has no valid default export, skipping`,
        );
        continue;
      }
      const metadata = plugin.metadata as PluginMetadata;
      const pluginId = metadata.pluginId;

      // Strategy and collector plugins contribute through these two extension
      // points. Any other one is a plugin the satellite cannot host, so it
      // fails that plugin's load loudly.
      const getExtensionPoint = <T>(ref: ExtensionPoint<T>): T => {
        if (ref.id === healthCheckStrategyExtensionPoint.id) {
          return strategyPoint({ plugin: metadata }) as T;
        }
        if (ref.id === healthCheckCollectorExtensionPoint.id) {
          return collectorPoint({ plugin: metadata }) as T;
        }
        throw new Error(
          `extension point "${ref.id}" is not available on a satellite`,
        );
      };

      let storedInit:
        | ((deps: Record<string, unknown>) => Promise<void>)
        | undefined;
      const env: Partial<BackendPluginRegistry> = {
        registerInit: ({ init }) => {
          storedInit = init as unknown as typeof storedInit;
        },
        registerAccessRules: () => {
          // No-op in satellite
        },
        getExtensionPoint,
      };
      await plugin.register(env);

      if (storedInit) {
        await storedInit({
          healthCheckRegistry: strategies,
          collectorRegistry: collectors,
          logger: {
            debug: (msg: string) => logger.debug(`[${pluginId}] ${msg}`),
            info: (msg: string) => logger.info(`[${pluginId}] ${msg}`),
            warn: (msg: string) => logger.warn(`[${pluginId}] ${msg}`),
            error: (msg: string) => logger.warn(`[${pluginId}] ${msg}`),
          },
        });
      }
      logger.info(`Loaded strategy plugin: ${pluginId}`);
    } catch (error) {
      logger.warn(
        `Failed to load plugin ${discovered.packageName}: ${extractErrorMessage(error)}`,
      );
    }
  }

  logger.info(
    `Loaded ${countLabel({ count: strategies.getStrategies().length, singular: "strategy", plural: "strategies" })}, ` +
      `${countLabel({ count: collectors.getCollectors().length, singular: "collector" })}`,
  );
  return { healthCheckRegistry: strategies, collectorRegistry: collectors };
}
