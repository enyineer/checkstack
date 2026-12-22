import path from "node:path";
import fs from "node:fs";
import type { Hono } from "hono";
import { eq, and, asc, inArray } from "drizzle-orm";
import { coreHooks, coreServices, type BackendPlugin } from "@checkstack/backend-api";
import { hostServices, type HostEventBus } from "@checkstack/backend-api/host";
import {
  BACKEND_PLUGIN_TYPES,
  corePluginMetadata,
  extractErrorMessage,
  isFirstPartyPackage,
  pluginError,
  pluginErrorCodeOf,
  type AccessRule,
  type PluginErrorCode,
} from "@checkstack/common";
import type { QueueManager } from "@checkstack/queue-api";
import { rootLogger } from "../logger";
import { runtimePackageDir } from "../services/plugin-installers/runtime-package-dir";
import { plugins } from "../schema";
import {
  discoverLocalPlugins,
  syncPluginsToDatabase,
} from "../utils/plugin-discovery";
import { createApiRouteHandler, createRestRouteHandler, registerApiRoute, registerRestRoute } from "./api-router";
import { importBackendModule } from "./backend-module";
import { bootstrapRuntimePlugins } from "./bootstrap-runtime-plugins";
import { createPackageMigrationsReader } from "../services/plugin-installers/package-migrations";
import { PluginCycleError, sortPlugins } from "./dependency-sorter";
import {
  findIncompatiblePlugins,
  findUnsatisfiedPlugins,
  type SkippedPlugin,
} from "./host-compatibility";
import { collectClientEdges } from "./plugin-clients";
import {
  assertIdsFree,
  displacedError,
  isBuiltinPluginId,
  takenIdError,
} from "./plugin-identity";
import {
  contractIssuesOf,
  initPlugin,
  migratePlugin,
  startPlugin,
  type PhaseHost,
} from "./plugin-phases";
import { registerPlugin, type PluginHostState } from "./register-plugin";
import type { PendingInit } from "./types";

export { registerPlugin } from "./register-plugin";

export interface PluginLoaderDeps extends PluginHostState {
  /** Receives the topological init order once it is known (for shutdown ordering). */
  onInitOrder?: (sortedIds: string[]) => void;
  /**
   * Called once `/api/:pluginId/*` is added to the root router and Phase 2
   * (per-plugin init) is about to start. From this point on, plugin RPC
   * routers come online incrementally as each plugin initializes, so
   * self-referencing HTTP calls (RPC made from `afterPluginsReady`) can be
   * allowed through the boot-time request gate without deadlocking.
   */
  onApiRouteRegistered?: () => void;
  /**
   * Receives each backend package that registered, with the plugin id it
   * registered under, so the platform can persist the mapping uninstall needs.
   * Called once, before migrations run.
   */
  onBackendPluginsLoaded?: (loaded: LoadedPackage[]) => Promise<void>;
  /** Called once the boot-time `accessRulesRegistered` hooks have been emitted. */
  onAccessRulesAnnounced?: () => void;
  /**
   * The platform release version the runtime plugins' `checkstack.engines` are
   * checked against at boot. Omit to skip the check (tests).
   */
  hostVersion?: string;
  /** Where this instance keeps the files of installed plugins. */
  runtimeDir?: string;
  /**
   * Receives the runtime plugins this boot leaves out, with the reason. The
   * platform starts without them: an installed plugin can be broken, a
   * platform that does not start because of it cannot be fixed from its UI.
   */
  onPluginsSkipped?: (plugins: SkippedPlugin[]) => Promise<void>;
  /**
   * What an administrator should know about a plugin that DID load (a migration
   * that was changed after it ran, a contribution nobody receives).
   */
  onPluginWarnings?: (args: {
    pluginId: string;
    warnings: string[];
  }) => Promise<void>;
  /** Receives each installed plugin once it runs. */
  onRuntimePluginStarted?: (plugin: PendingInit) => void;
  /**
   * Remove everything a plugin registered in this process. Called for a plugin
   * that is left out after it registered.
   */
  unloadPlugin: (args: { pluginId: string }) => Promise<void>;
}

/** A backend package and the plugin it registered. */
export interface LoadedPackage {
  packageName: string;
  metadataPluginId: string;
}

interface PluginRow {
  name: string;
  path: string;
  type: string;
  isUninstallable: boolean;
  /** Set when a built-in plugin took over this package's id. */
  dataSchema?: string | null;
}

/** The package name of a plugin loaded from a directory (the dev server). */
function packageNameAt({ pluginPath }: { pluginPath: string }): string | undefined {
  const manifest = path.join(pluginPath, "package.json");
  if (pluginPath === "" || !fs.existsSync(manifest)) return undefined;
  const { name } = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
    name?: unknown;
  };
  return typeof name === "string" ? name : undefined;
}

/**
 * Loads all plugins: the boot sequence.
 *
 * 1. Import and register every plugin.
 * 2. Sort them by their dependencies.
 * 3. Migrate ALL of them, then initialize ALL of them. Two passes, so no
 *    plugin's `init` (which may start background database work) runs while
 *    another plugin is still migrating.
 * 4. Check every contract, announce the access rules, start the jobs.
 * 5. Run every `afterPluginsReady`.
 *
 * A failure of a plugin that ships with the platform stops the boot: the
 * platform is broken and a supervisor should restart it. A failure of a plugin
 * that was INSTALLED into this instance leaves that plugin out, together with
 * the ones that need it, reports why, and everything else runs.
 */
export async function loadPlugins({
  rootRouter,
  manualPlugins = [],
  manualPluginPaths,
  skipDiscovery = false,
  deps,
}: {
  rootRouter: Hono;
  manualPlugins?: BackendPlugin[];
  /**
   * Optional `pluginId -> on-disk plugin dir` map for manually-loaded plugins.
   * With an entry, the plugin's Drizzle migrations (`<dir>/drizzle`) are
   * applied just like a discovered plugin's. The dev server passes it, so a
   * scaffolded plugin's tables exist on first boot.
   */
  manualPluginPaths?: Map<string, string>;
  /** When true, skip filesystem plugin discovery (for testing) */
  skipDiscovery?: boolean;
  deps: PluginLoaderDeps;
}) {
  const skipped: SkippedPlugin[] = [];
  const report = async (list: SkippedPlugin[]) => {
    if (list.length === 0) return;
    for (const plugin of list) {
      rootLogger.error(`⛔ Skipping plugin ${plugin.name}: ${plugin.message}`);
    }
    skipped.push(...list);
    await deps.onPluginsSkipped?.(list);
  };

  const rows = skipDiscovery
    ? []
    : await discoverPluginRows({ deps, report, skipped });
  if (rows.length === 0 && manualPlugins.length === 0) {
    rootLogger.info("ℹ️  No enabled plugins found.");
    return;
  }

  // ---- 1. Import and register --------------------------------------------
  const pendingInits: PendingInit[] = [];
  const providedBy = new Map<string, string>();
  const queueManager = await optionalQueueManager({ deps });
  const loaded: LoadedPackage[] = [];
  const packageOf = new Map<string, string>();

  /** Leave a runtime plugin out: undo what it registered and report it. */
  const leaveOut = async ({
    pluginId,
    packageName,
    error,
  }: {
    pluginId: string | undefined;
    packageName: string;
    error: unknown;
  }) => {
    if (pluginId !== undefined) {
      await unload({ pluginId, pendingInits, providedBy, deps });
    }
    await report([
      {
        name: packageName,
        pluginId,
        message: extractErrorMessage(error),
        code: pluginErrorCodeOf(error),
      },
    ]);
  };

  const registerFrom = async ({
    row,
    load,
  }: {
    row: Pick<PluginRow, "name" | "path" | "isUninstallable" | "dataSchema">;
    load: () => Promise<BackendPlugin | undefined>;
  }) => {
    let pluginId: string | undefined;
    try {
      const backendPlugin = await load();
      const declaredId = backendPlugin?.metadata?.pluginId;
      if (backendPlugin && declaredId !== undefined) {
        assertIdFree({
          backendPlugin,
          packageName: row.name,
          runtimeInstalled: row.isUninstallable,
          dataSchema: row.dataSchema ?? undefined,
          packageOf,
        });
        pluginId = declaredId;
        packageOf.set(declaredId, row.name);
      }
      await registerPlugin({
        backendPlugin,
        pluginPath: row.path,
        pluginName: row.name,
        runtimeInstalled: row.isUninstallable,
        pendingInits,
        providedBy,
        deps,
        queueManager,
      });
      if (pluginId !== undefined) {
        loaded.push({ packageName: row.name, metadataPluginId: pluginId });
      }
    } catch (error) {
      if (!row.isUninstallable) {
        rootLogger.error(`❌ Failed to load ${row.name} from ${row.path}:`, error);
        throw pluginError({
          code: pluginErrorCodeOf(error) ?? "CSP102",
          message: `Failed to load plugin ${row.name}: ${extractErrorMessage(error)}`,
          cause: error,
        });
      }
      if (pluginId !== undefined) packageOf.delete(pluginId);
      await leaveOut({ pluginId, packageName: row.name, error });
    }
  };

  for (const row of rows) {
    rootLogger.debug(`🔌 Loading module ${row.name}...`);
    await registerFrom({
      row,
      load: async () => {
        const pluginModule = await importBackendModule({
          name: row.name,
          path: row.path,
          type: row.type,
          runtimeInstalled: row.isUninstallable,
        });
        return pluginModule.default;
      },
    });
  }

  // Persist which plugin id each package registered under: uninstall tears
  // down and deletes by it (a package name keys nothing in-process).
  await deps.onBackendPluginsLoaded?.(loaded);

  // Plugins handed over as objects: the dev server's and those of tests.
  for (const backendPlugin of manualPlugins) {
    const pluginPath =
      manualPluginPaths?.get(backendPlugin.metadata.pluginId) ?? "";
    await registerFrom({
      row: {
        name: packageNameAt({ pluginPath }) ?? backendPlugin.metadata.pluginId,
        path: pluginPath,
        isUninstallable: false,
      },
      load: async () => backendPlugin,
    });
  }

  /** Leave out every runtime plugin that needs something that is not here. */
  const dropUnsatisfied = async () => {
    const unsatisfied = findUnsatisfiedPlugins({
      pendingInits,
      providedBy,
      isServiceAvailable: (ref) => deps.registry.has(ref),
      loadedPluginIds: new Set(deps.pluginMetadataRegistry.keys()),
      skipped,
    });
    for (const { pluginId, error } of unsatisfied) {
      await leaveOut({
        pluginId,
        packageName: packageOf.get(pluginId) ?? pluginId,
        error,
      });
    }
  };
  await dropUnsatisfied();

  // ---- 2. Sort ------------------------------------------------------------
  const logger = await deps.registry.get(coreServices.logger, corePluginMetadata);
  const sortedIds = await sortOrLeaveOut({
    pendingInits,
    providedBy,
    logger,
    deps,
    leaveOut: async ({ pluginId, error }) => {
      await leaveOut({
        pluginId,
        packageName: packageOf.get(pluginId) ?? pluginId,
        error,
      });
      await dropUnsatisfied();
    },
  });
  rootLogger.debug(`✅ Initialization Order: ${sortedIds.join(" -> ")}`);
  deps.onInitOrder?.(sortedIds);

  registerRoutes({ rootRouter, deps });

  // Routes are on the root router now. Open the request gate here, BEFORE the
  // plugins initialize, so that:
  //   - the static module-load endpoints (/api/plugins, /api/about, ...) stop
  //     hanging behind the boot gate;
  //   - RPC calls made from `afterPluginsReady` can loop through the HTTP
  //     server without deadlocking on init completion.
  // A request to a plugin that has not initialized yet gets an error from the
  // api-router, which is preferable to a hang of several seconds.
  deps.onApiRouteRegistered?.();

  const pendingOf = (id: string) =>
    pendingInits.find((pending) => pending.metadata.pluginId === id);

  /**
   * Run one phase for every plugin, in dependency order. A runtime plugin that
   * fails is left out with the plugins that need it; a built-in one stops the
   * boot.
   */
  const runPhase = async (run: (plugin: PendingInit) => Promise<void>) => {
    for (const id of sortedIds) {
      const plugin = pendingOf(id);
      if (!plugin) continue;
      try {
        await run(plugin);
      } catch (error) {
        rootLogger.error(`❌ ${extractErrorMessage(error)}`, error);
        if (!plugin.runtimeInstalled) throw error;
        await leaveOut({
          pluginId: id,
          packageName: plugin.packageName ?? id,
          error,
        });
        await dropUnsatisfied();
      }
    }
  };

  // ---- 3. Migrate everything, then initialize everything -------------------
  const displacedPlugins: SkippedPlugin[] = [];
  await runPhase(async (plugin) => {
    const { pluginId } = plugin.metadata;
    const warnings = await migratePlugin({
      pluginId,
      owner: plugin.runtimeInstalled
        ? { kind: "installed", packageName: plugin.packageName ?? pluginId }
        : isBuiltinPluginId({ pluginId })
          ? {
              kind: "built-in",
              readPackageMigrations: createPackageMigrationsReader({
                registry: deps.registry,
              }),
              onDisplaced: (displaced) => {
                for (const { packageName, schema } of displaced) {
                  if (schema === undefined) continue;
                  const error = displacedError({ packageName, pluginId, schema });
                  displacedPlugins.push({
                    name: packageName,
                    pluginId,
                    message: error.message,
                    code: error.code,
                  });
                }
              },
            }
          : undefined,
      previousPluginIds: plugin.metadata.previousPluginIds,
      pluginPath: plugin.pluginPath,
    });
    if (warnings.length > 0 && plugin.runtimeInstalled) {
      await deps.onPluginWarnings?.({
        pluginId: plugin.metadata.pluginId,
        warnings,
      });
    }
  });

  // They were left out already; now the reason also says where their data is.
  await report(displacedPlugins);

  // Read per plugin, so a plugin left out earlier no longer counts.
  const phaseHost = (): PhaseHost => ({
    registry: deps.registry,
    db: deps.db,
    installedPluginIds: new Set([
      ...pendingInits.map((pending) => pending.metadata.pluginId),
      ...deps.pluginMetadataRegistry.keys(),
    ]),
  });

  await runPhase(async (plugin) => {
    rootLogger.info(`🚀 Initializing ${plugin.metadata.pluginId}...`);
    await initPlugin({ plugin, host: phaseHost() });
  });

  const eventBus = await deps.registry.get(hostServices.eventBus, corePluginMetadata);

  // `pluginInitialized` halts the boot when it cannot be emitted: continuing
  // would leave the platform half wired. See the plugin hook policy page.
  await runPhase(async (plugin) => {
    const { pluginId } = plugin.metadata;
    try {
      await eventBus.emit({
        hook: coreHooks.pluginInitialized,
        payload: { pluginId },
      });
    } catch (error) {
      throw pluginError({
        code: "CSP111",
        message: `The pluginInitialized hook of plugin '${pluginId}' could not be delivered: ${extractErrorMessage(error)}`,
        cause: error,
      });
    }
  });

  // ---- 4. Check the contracts, announce, start the jobs -------------------
  await checkContracts({ deps, pendingInits, packageOf, leaveOut });
  await announceAccessRules({ deps, eventBus });
  deps.onAccessRulesAnnounced?.();

  // Every plugin has initialized, so the queue backends and every consumer
  // group are known: start the jobs and workers plugins registered.
  await runPhase(async (plugin) => {
    await plugin.jobs?.activate();
  });

  // ---- 5. afterPluginsReady, in dependency order ---------------------------
  await runPhase((plugin) =>
    startPlugin({
      plugin,
      host: phaseHost(),
      eventBus,
      track: deps.trackHookSubscription,
    }),
  );
  rootLogger.debug("✅ All afterPluginsReady callbacks complete");
  for (const plugin of pendingInits) {
    if (plugin.runtimeInstalled) deps.onRuntimePluginStarted?.(plugin);
  }

  await warnUnofferedPoints({ deps });

  // Every plugin is settled: tell the subscribers that were waiting for that.
  try {
    await eventBus.emitLocal({ hook: coreHooks.pluginsReady, payload: {} });
    // Every listener exists now: start relaying the transactional outbox.
    eventBus.startOutboxRelay?.();
  } catch (error) {
    throw pluginError({
      code: "CSP111",
      message: `A pluginsReady subscriber failed: ${extractErrorMessage(error)}`,
      cause: error,
    });
  }
}

/**
 * The packages to load: the ones in this repository or image, synced to the
 * shared `plugins` table, then the ones installed into this instance. Built-in
 * first, installed ones in the order they were installed, so who owns a
 * contested plugin id never depends on the database's row order.
 */
async function discoverPluginRows({
  deps,
  report,
  skipped,
}: {
  deps: PluginLoaderDeps;
  report: (list: SkippedPlugin[]) => Promise<void>;
  skipped: readonly SkippedPlugin[];
}): Promise<PluginRow[]> {
  rootLogger.info("🔍 Discovering plugins...");
  const workspaceRoot = path.join(__dirname, "..", "..", "..", "..");
  // Backend plugins drive backend loading. Core frontend plugins that ship a
  // public Module Federation remote (`checkstack.publicRemote: true`) are
  // synced too, so the `/assets/plugins/<name>/*` route can serve their built
  // `dist/` to the lean public status-page bundle. One call, so the prune of
  // rows absent from the list keeps both. Ordinary core frontend plugins are
  // bundled into the admin app and get no row.
  const localPlugins = [
    ...discoverLocalPlugins({ workspaceRoot, type: "backend" }),
    ...discoverLocalPlugins({ workspaceRoot, type: "plugin" }),
    ...discoverLocalPlugins({ workspaceRoot, type: "frontend" }).filter(
      (plugin) => plugin.publicRemote,
    ),
  ];
  rootLogger.debug(`   -> Found ${localPlugins.length} local plugin package(s)`);
  await syncPluginsToDatabase({ localPlugins, db: deps.db });

  // Host compatibility, BEFORE anything of a runtime plugin is fetched,
  // imported, registered, sorted or migrated. Migrations are forward-only: a
  // plugin refused after its migrations ran would leave a database migrated
  // for a plugin that never loads.
  if (deps.hostVersion) {
    const runtimeRows = await deps.db
      .select()
      .from(plugins)
      .where(eq(plugins.isUninstallable, true));
    await report(
      findIncompatiblePlugins({
        rows: runtimeRows,
        hostVersion: deps.hostVersion,
      }),
    );
  }
  const skippedNames = () => new Set(skipped.map((plugin) => plugin.name));

  // Restore runtime-installed plugins missing on this instance's disk from the
  // shared artifact store. This is what lets a fresh replica recover the full
  // plugin set from Postgres alone.
  await report(
    await bootstrapRuntimePlugins({
      db: deps.db,
      registry: deps.registry,
      runtimeDir: deps.runtimeDir,
      skipNames: skippedNames(),
    }),
  );

  const enabledRows = await deps.db
    .select()
    .from(plugins)
    .where(
      and(
        eq(plugins.enabled, true),
        inArray(plugins.type, [...BACKEND_PLUGIN_TYPES]),
      ),
    )
    .orderBy(asc(plugins.isUninstallable), asc(plugins.id));
  const names = skippedNames();
  return enabledRows
    .filter((row) => !names.has(row.name))
    .map((row) =>
      // The row's path is the one of the instance that installed the plugin.
      row.isUninstallable && deps.runtimeDir
        ? {
            ...row,
            path: runtimePackageDir({
              runtimeDir: deps.runtimeDir,
              packageName: row.name,
            }),
          }
        : row,
    );
}

/** The queue manager `env.registerJob` / `env.registerWorker` run on. */
async function optionalQueueManager({
  deps,
}: {
  deps: PluginLoaderDeps;
}): Promise<QueueManager | undefined> {
  // A registry without one (some tests) cannot start jobs.
  if (!deps.registry.has(coreServices.queueManager)) return undefined;
  return deps.registry.get(coreServices.queueManager, corePluginMetadata);
}

/** Refuse an id (or a former id) that another package owns. */
function assertIdFree({
  backendPlugin,
  packageName,
  runtimeInstalled,
  dataSchema,
  packageOf,
}: {
  backendPlugin: BackendPlugin;
  packageName: string;
  runtimeInstalled: boolean;
  dataSchema: string | undefined;
  /** plugin id -> package, of the plugins registered so far. */
  packageOf: ReadonlyMap<string, string>;
}): void {
  const { pluginId, previousPluginIds = [] } = backendPlugin.metadata;
  if (
    runtimeInstalled &&
    dataSchema !== undefined &&
    isBuiltinPluginId({ pluginId })
  ) {
    throw displacedError({ packageName, pluginId, schema: dataSchema });
  }
  const taken = packageOf.get(pluginId);
  if (taken !== undefined) {
    throw takenIdError({
      packageName,
      owner: { pluginId, packageName: runtimeInstalled ? taken : undefined },
    });
  }
  // The platform's own packages ARE the owners of the built-in ids.
  if (!runtimeInstalled && isFirstPartyPackage({ name: packageName })) return;
  const installed = [...packageOf].map(([id, name]) => ({
    packageName: name,
    pluginId: id,
  }));
  assertIdsFree({ pluginId, previousPluginIds, packageName, installed });
}

/** Undo a registration and forget the plugin in the loader's own lists. */
async function unload({
  pluginId,
  pendingInits,
  providedBy,
  deps,
}: {
  pluginId: string;
  pendingInits: PendingInit[];
  providedBy: Map<string, string>;
  deps: PluginLoaderDeps;
}): Promise<void> {
  const index = pendingInits.findIndex((p) => p.metadata.pluginId === pluginId);
  if (index !== -1) pendingInits.splice(index, 1);
  for (const [serviceId, provider] of providedBy) {
    if (provider === pluginId) providedBy.delete(serviceId);
  }
  await deps.unloadPlugin({ pluginId });
}

/**
 * Sort by dependencies. A circle that involves an installed plugin costs that
 * plugin, not the boot.
 */
async function sortOrLeaveOut({
  pendingInits,
  providedBy,
  logger,
  deps,
  leaveOut,
}: {
  pendingInits: PendingInit[];
  providedBy: Map<string, string>;
  logger: Parameters<typeof sortPlugins>[0]["logger"];
  deps: PluginLoaderDeps;
  leaveOut: (args: { pluginId: string; error: unknown }) => Promise<void>;
}): Promise<string[]> {
  for (;;) {
    try {
      return sortPlugins({
        pendingInits,
        providedBy,
        logger,
        // Plugin clients (`registerInit({ clients })`) order the provider first
        // and fail on a required client of a plugin that is not installed.
        softEdges: collectClientEdges({
          plugins: pendingInits.map((p) => ({
            pluginId: p.metadata.pluginId,
            clients: p.clients,
          })),
          knownPluginIds: deps.pluginMetadataRegistry.keys(),
        }),
      });
    } catch (error) {
      if (!(error instanceof PluginCycleError)) throw error;
      const removable = error.cycle.find((step) =>
        pendingInits.some(
          (p) => p.metadata.pluginId === step.pluginId && p.runtimeInstalled,
        ),
      );
      if (!removable) throw error;
      await leaveOut({ pluginId: removable.pluginId, error });
    }
  }
}

/**
 * Mount `/api/*` (oRPC wire format) and `/rest/*` (REST/OpenAPI shape). Both
 * share the plugin routers and the per-request context; they differ only in how
 * a request is decoded and matched to a procedure.
 */
function registerRoutes({
  rootRouter,
  deps,
}: {
  rootRouter: Hono;
  deps: PluginLoaderDeps;
}): void {
  registerApiRoute(
    rootRouter,
    createApiRouteHandler({
      registry: deps.registry,
      pluginRpcRouters: deps.pluginRpcRouters,
      pluginHttpHandlers: deps.pluginHttpHandlers,
      pluginMetadataRegistry: deps.pluginMetadataRegistry,
    }),
  );
  registerRestRoute(
    rootRouter,
    createRestRouteHandler({
      registry: deps.registry,
      pluginRpcRouters: deps.pluginRpcRouters,
      pluginMetadataRegistry: deps.pluginMetadataRegistry,
    }),
  );
}

/**
 * Check every contract, once every plugin has initialized (a contract may name
 * a rule another plugin registers from its own `init`). All problems of the
 * built-in plugins are reported together.
 */
async function checkContracts({
  deps,
  pendingInits,
  packageOf,
  leaveOut,
}: {
  deps: PluginLoaderDeps;
  pendingInits: readonly PendingInit[];
  packageOf: ReadonlyMap<string, string>;
  leaveOut: (args: {
    pluginId: string;
    packageName: string;
    error: unknown;
  }) => Promise<void>;
}): Promise<void> {
  const removable = new Set(
    pendingInits
      .filter((pending) => pending.runtimeInstalled)
      .map((pending) => pending.metadata.pluginId),
  );
  const fatal: { code: PluginErrorCode; message: string }[] = [];
  const pluginIds = new Set(
    [...deps.pluginContractRegistry.keys()].map((key) => key.split("@")[0]!),
  );
  for (const pluginId of pluginIds) {
    const packageName = packageOf.get(pluginId);
    const issues = contractIssuesOf({
      pluginId,
      packageName,
      contracts: deps.pluginContractRegistry,
      registeredRuleIds: new Set(deps.registeredAccessRules.map((r) => r.id)),
      registeredResourceTypes: deps.registeredResourceTypes,
    });
    if (issues.length === 0) continue;
    if (!removable.has(pluginId)) {
      fatal.push(...issues);
      continue;
    }
    await leaveOut({
      pluginId,
      packageName: packageName ?? pluginId,
      error: contractError({ issues }),
    });
  }
  if (fatal.length > 0) throw contractError({ issues: fatal });
}

function contractError({
  issues,
}: {
  issues: readonly { code: PluginErrorCode; message: string }[];
}) {
  const [first] = issues;
  return pluginError({
    code: first?.code ?? "CSP401",
    message: `Contract validation failed:\n${issues
      .map((issue) => `- ${issue.message} [${issue.code}]`)
      .join("\n")}`,
  });
}

/**
 * Emit `accessRulesRegistered` for every plugin.
 *
 * A failing subscriber does not stop the boot: the hook feeds stores that
 * mirror the rules (a database cache), so the failure is stale data in one
 * consumer, not a platform that is wired wrong. See the plugin hook policy page.
 */
async function announceAccessRules({
  deps,
  eventBus,
}: {
  deps: PluginLoaderDeps;
  eventBus: HostEventBus;
}): Promise<void> {
  const byPlugin = new Map<string, AccessRule[]>();
  for (const rule of deps.registeredAccessRules) {
    byPlugin.set(rule.pluginId, [...(byPlugin.get(rule.pluginId) ?? []), rule]);
  }
  let failures = 0;
  for (const [pluginId, accessRules] of byPlugin) {
    try {
      await eventBus.emit({
        hook: coreHooks.accessRulesRegistered,
        payload: { pluginId, accessRules },
      });
    } catch (error) {
      failures += 1;
      rootLogger.error(
        `❌ accessRulesRegistered hook subscriber threw for ${pluginId}; continuing boot:`,
        error,
      );
    }
  }
  if (failures > 0) {
    rootLogger.error(
      `❌ ${failures} accessRulesRegistered hook subscriber(s) failed during boot. The platform continues, but consumers of access rules may be stale.`,
    );
  }
}

/** Say which contributions reach nobody, and whom to install. */
export async function warnUnofferedPoints({
  deps,
}: {
  deps: Pick<PluginLoaderDeps, "extensionPointManager" | "onPluginWarnings">;
}): Promise<void> {
  const byContributor = new Map<string, string[]>();
  for (const { id, contributors } of deps.extensionPointManager.listUnoffered()) {
    for (const pluginId of contributors) {
      const { message } = pluginError({
        code: "CSP205",
        message: `Plugin '${pluginId}' contributes to extension point '${id}', but no installed plugin offers it, so the contribution has no effect. Install the plugin that owns '${id}', or check the id.`,
      });
      rootLogger.warn(`⚠️  ${message}`);
      byContributor.set(pluginId, [
        ...(byContributor.get(pluginId) ?? []),
        message,
      ]);
    }
  }
  for (const [pluginId, warnings] of byContributor) {
    await deps.onPluginWarnings?.({ pluginId, warnings });
  }
}
