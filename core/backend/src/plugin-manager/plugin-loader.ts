import { hostServices } from "@checkstack/backend-api/host";
import path from "node:path";
import fs from "node:fs";
import type { Hono } from "hono";
import { z } from "zod";
import { eq, and, inArray } from "drizzle-orm";
import type {
  CleanupHandler,
  ClientsContext,
  ClientsSpec,
  PluginReadinessCheck,
  ExtensionPoint,
  SafeDatabase,
  ShutdownHook,
} from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import {
  coreServices,
  BackendPlugin,
  AfterPluginsReadyContext,
  DatabaseDeps,
  InitResultContext,
  ServiceRef,
  Deps,
  ResolvedDeps,
  coreHooks,
  RpcContext,
  type HookUnsubscribe,
} from "@checkstack/backend-api";
import {
  BACKEND_PLUGIN_TYPES,
  countLabel,
  isFirstPartyPackage,
  type AccessRule,
  type InstanceAccess, corePluginMetadata } from "@checkstack/common";
import {
  auditContractInputBounds,
  extractErrorMessage,
} from "@checkstack/common";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { rootLogger } from "../logger";
import type { ServiceRegistry } from "../services/service-registry";
import { registerPluginSettings } from "./settings-registry";
import { plugins } from "../schema";
import { prepareRuntimeMigrationsFolder } from "../utils/strip-public-schema";
import { runPluginMigrations } from "../utils/run-plugin-migrations";
import { adoptPreviousPluginData } from "../utils/adopt-previous-plugin-data";
import { adminPool } from "../db";
import {
  discoverLocalPlugins,
  syncPluginsToDatabase,
} from "../utils/plugin-discovery";
import { verifyAndBackfillArtifactDigest } from "../services/plugin-installers/reload-verification";
import { eraseInit, type PendingInit } from "./types";
import { sortPlugins } from "./dependency-sorter";
import { importBackendModule } from "./backend-module";
import {
  findIncompatiblePlugins,
  findUnsatisfiedPlugins,
  type IncompatiblePlugin,
} from "./host-compatibility";
import {
  createApiRouteHandler,
  createRestRouteHandler,
  registerApiRoute,
  registerRestRoute,
} from "./api-router";
import type { ExtensionPointManager } from "./extension-points";
import { Router } from "@orpc/server";
import { AnyContractRouter } from "@orpc/contract";
import type {
  CapabilityDefinition,
  PluginMetadata,
} from "@checkstack/common";
import { assertCapabilitiesOwnedBy } from "./capability-registration";
import { createResourceRegistrar } from "./resource-registration";
import { createScopedDb } from "../utils/scoped-db";
import { buildAfterPluginsReadyContext } from "./plugin-on-hook";
import { createPluginJobs, type PluginJobs } from "./plugin-jobs";
import { createUserDeletedSubscriber } from "./plugin-user-deleted";
import { collectClientEdges, resolveClients } from "./plugin-clients";
import {
  deregisterVersionedRouters,
  registerVersionedRouter,
} from "./versioned-router";
import { readPackageName } from "../utils/dev-plugin-paths";
import { needsRuntimeInstall } from "../services/plugin-installers/runtime-package-dir";

export interface PluginLoaderDeps {
  registry: ServiceRegistry;
  pluginRpcRouters: Map<string, unknown>;
  pluginHttpHandlers: Map<string, (req: Request) => Promise<Response>>;
  extensionPointManager: ExtensionPointManager;
  registeredAccessRules: (AccessRule & { pluginId: string })[];
  getAllAccessRules: () => AccessRule[];
  /** Backing list of every registered capability (appended by `registerCapabilities`). */
  registeredCapabilities: CapabilityDefinition[];
  getAllCapabilities: () => CapabilityDefinition[];
  getAnonymousUsableAccessRuleIds: () => string[];
  getResourceKinds: () => {
    resourceType: string;
    label: string;
    /** Plural of `label` ("Health checks"). */
    labelPlural: string;
    pluginId: string;
    createCapable: boolean;
  }[];
  db: SafeDatabase<Record<string, unknown>>;
  /**
   * Map of pluginId -> PluginMetadata for request-time context injection.
   */
  pluginMetadataRegistry: Map<string, PluginMetadata>;
  /** Package directory by plugin id, for a plugin that has one (its migrations). */
  pluginPaths?: Map<string, string>;
  /**
   * Map of pluginId -> cleanup handlers (stored in registration order, executed LIFO)
   */
  cleanupHandlers: Map<string, CleanupHandler[]>;
  /**
   * Adds a plugin's readiness probe to the host's `/.checkstack/ready` registry, namespaced
   * as `<pluginId>.<name>` and owned by the plugin (removed on uninstall).
   */
  registerReadinessCheck: (args: {
    pluginId: string;
    check: PluginReadinessCheck;
  }) => void;
  /** Map of pluginId -> shutdown hooks (registration order, run LIFO at shutdown). */
  shutdownHooks: Map<string, ShutdownHook[]>;
  /** Receives the topological init order once it is known (for shutdown ordering). */
  onInitOrder?: (sortedIds: string[]) => void;
  /**
   * Map of pluginId -> contract for OpenAPI generation.
   */
  pluginContractRegistry: Map<string, AnyContractRouter>;
  /**
   * Called once `/api/:pluginId/*` is added to the root router and Phase 2
   * (per-plugin init) is about to start. From this point on, plugin RPC
   * routers come online incrementally as each plugin initializes — so
   * self-referencing HTTP calls (e.g. RPC made from `afterPluginsReady`)
   * can be allowed through the boot-time request gate without deadlocking.
   */
  onApiRouteRegistered?: () => void;
  /** Registers the plugin-owned access rules a contract uses (see `rpc.registerRouter`). */
  registerContractAccessRules: (args: {
    pluginId: string;
    contract: AnyContractRouter;
  }) => void;
  /**
   * Keeps the unsubscribe of every hook subscription a plugin makes (keyed by
   * its metadata id), so uninstalling the plugin at runtime removes them.
   */
  trackHookSubscription?: (args: {
    pluginId: string;
    unsubscribe: HookUnsubscribe;
  }) => void;
  /** Receives each plugin's started jobs and workers (stopped on uninstall). */
  trackPluginJobs?: (args: { pluginId: string; jobs: PluginJobs }) => void;
  /**
   * Receives the (package name -> metadata plugin id) pairs of the backend
   * packages that loaded, so the platform can persist the mapping uninstall
   * needs. Called once, before migrations run.
   */
  onBackendPluginsLoaded?: (
    loaded: Array<{ packageName: string; metadataPluginId: string }>,
  ) => Promise<void>;
  /**
   * Awaited once every plugin's `init` has run and before any
   * `afterPluginsReady`: the platform starts here what plugins contribute in
   * `init` and use from `afterPluginsReady` on (the cache backend).
   */
  onPluginsInitialized?: () => Promise<void>;
  /** Called once the boot-time `accessRulesRegistered` hooks have been emitted. */
  onAccessRulesAnnounced?: () => void;
  /**
   * The platform release version the runtime plugins' `checkstack.engines` are
   * checked against at boot. Omit to skip the check (tests).
   */
  hostVersion?: string;
  /**
   * Receives the runtime plugins skipped because their `checkstack.engines`
   * excludes this host (and the plugins that depend on them), so the platform
   * can report them. Called before any migration runs.
   */
  onIncompatiblePlugins?: (plugins: IncompatiblePlugin[]) => Promise<void>;
}

/**
 * Resolves a human-identifiable name for a plugin module so diagnostics never
 * render the opaque literal "unknown". Prefers the declared `pluginId`, then
 * the package name from the database/discovery row, then the on-disk path.
 */
function resolvePluginIdentifier({
  backendPlugin,
  pluginName,
  pluginPath,
}: {
  backendPlugin: BackendPlugin | undefined;
  pluginName?: string;
  pluginPath: string;
}): string {
  const pluginId = backendPlugin?.metadata?.pluginId;
  if (pluginId) {
    return pluginId;
  }
  if (pluginName) {
    return pluginName;
  }
  if (pluginPath) {
    return pluginPath;
  }
  return "unknown";
}

/**
 * Registers a single plugin - called during Phase 1.
 */
export async function registerPlugin({
  backendPlugin,
  pluginPath,
  pluginName,
  pendingInits,
  providedBy,
  deps,
  queueManager,
}: {
  /**
   * The queue manager `env.registerJob` / `env.registerWorker` run on. Absent
   * only in tests that never register one.
   */
  queueManager?: QueueManager;
  /**
   * The plugin module's default export. Typed as possibly `undefined` because
   * a package mis-typed as `checkstack.type: "backend"` may have no default
   * export at all (`pluginModule.default` is `undefined` at runtime); the guard
   * below handles that case explicitly.
   */
  backendPlugin: BackendPlugin | undefined;
  pluginPath: string;
  /**
   * Package name of the plugin from its database/discovery row. Used so the
   * "no register() export" diagnostic can name the offending package even when
   * its module has no default export carrying `metadata.pluginId`.
   */
  pluginName?: string;
  pendingInits: PendingInit[];
  providedBy: Map<string, string>;
  deps: PluginLoaderDeps;
}) {
  if (!backendPlugin || typeof backendPlugin.register !== "function") {
    const identifier = resolvePluginIdentifier({
      backendPlugin,
      pluginName,
      pluginPath,
    });
    rootLogger.warn(
      `Plugin '${identifier}' has no backend register() export and was skipped. ` +
        `If this package is a host-consumed library rather than a runtime plugin, ` +
        `set its package.json "checkstack.type" to "tooling" (or "backend-api" for a plugin's contract package) so it is not discovered as a backend plugin.`,
    );
    return;
  }

  const pluginId = backendPlugin.metadata.pluginId;
  // The host decides first-party-ness from the package it loaded, overriding
  // anything the plugin's own metadata claims.
  const hostMetadata = {
    ...backendPlugin.metadata,
    firstParty:
      pluginName !== undefined && isFirstPartyPackage({ name: pluginName }),
  };

  // Store metadata for request-time context injection
  deps.pluginMetadataRegistry.set(pluginId, backendPlugin.metadata);
  if (pluginPath) deps.pluginPaths?.set(pluginId, pluginPath);

  // `register` DECLARES (init, services, extension points offered, rules); it
  // never contributes. Contributions happen in `init`, where the services they
  // need exist, so `getExtensionPoint` is refused until `register` has returned.
  let registering = true;

  const registerAccessRulesFor = (accessRules: AccessRule[]) => {
    // Store access rules with pluginId prefix to namespace them
    const known = new Set(deps.registeredAccessRules.map((r) => r.id));
    const prefixed = accessRules
      .map((rule) => ({
        ...rule,
        pluginId: pluginId,
        id: `${pluginId}.${rule.id}`,
      }))
      .filter((rule) => !known.has(rule.id));
    deps.registeredAccessRules.push(...prefixed);
    rootLogger.debug(
      `   -> Registered ${countLabel({ count: prefixed.length, singular: "access rule" })} for ${pluginId}`,
    );
  };
  const resources = createResourceRegistrar({
    metadata: backendPlugin.metadata,
    registerAccessRules: registerAccessRulesFor,
    registerCapabilities: (capabilities) => {
      assertCapabilitiesOwnedBy({ pluginId, capabilities });
      deps.registeredCapabilities.push(...capabilities);
    },
    // Read as core: the platform publishes on the plugin's behalf (see the
    // runtime install path in plugin-manager.ts).
    getResolverRegistry: () =>
      deps.registry.get(hostServices.resourceResolverRegistry, corePluginMetadata),
  });

  // Jobs, workers and user-deleted cleanups registered through `env`; handed to
  // the plugin's pending init so the loader activates them at the right phase.
  const jobs = createPluginJobs({
    pluginId,
    queueManager,
    getLogger: () => deps.registry.get(coreServices.logger, { pluginId }),
  });
  deps.trackPluginJobs?.({ pluginId, jobs });
  const userDeletedHandlers: NonNullable<PendingInit["userDeletedHandlers"]> =
    [];

  // Execute Register (a plugin may declare asynchronously)
  await backendPlugin.register({
    registerInit: <
      D extends Deps,
      S extends Record<string, unknown> | undefined = undefined,
      R = void,
      C extends ClientsSpec = Record<never, never>,
    >(args: {
      deps: D;
      clients?: C;
      schema?: S;
      contributes?: ExtensionPoint<unknown>[];
      init: (
        deps: ResolvedDeps<D> & DatabaseDeps<S> & ClientsContext<C>,
      ) => Promise<R>;
      afterPluginsReady?: (
        deps: ResolvedDeps<D> &
          DatabaseDeps<S> &
          ClientsContext<C> &
          AfterPluginsReadyContext &
          InitResultContext<R>,
      ) => Promise<void>;
    }) => {
      const erased = eraseInit({
        init: args.init,
        afterPluginsReady: args.afterPluginsReady,
      });
      pendingInits.push({
        metadata: backendPlugin.metadata,
        pluginPath: pluginPath,
        deps: args.deps,
        clients: args.clients,
        jobs,
        userDeletedHandlers,
        contributes: args.contributes,
        init: resources.wrapInit(erased.init),
        afterPluginsReady: erased.afterPluginsReady,
        schema: args.schema,
      });
    },
    registerJob: jobs.registerJob,
    registerWorker: jobs.registerWorker,
    onUserDeleted: ({ handler, workerGroup }) => {
      userDeletedHandlers.push({
        handler,
        workerGroup: workerGroup ?? "user-cleanup",
      });
    },
    registerService: ({ ref, impl }: { ref: ServiceRef<unknown>; impl: unknown }) => {
      deps.registry.register(ref, impl);
      providedBy.set(ref.id, pluginId);
      rootLogger.debug(`   -> Registered service '${ref.id}'`);
    },
    registerServiceFactory: ({ ref, factory }) => {
      deps.registry.registerFactory(ref, (consumer) => factory({ consumer }));
      providedBy.set(ref.id, pluginId);
      rootLogger.debug(`   -> Registered bound service '${ref.id}'`);
    },
    // Registry-backed resolver for arbitrary cross-plugin refs. The
    // consumer identity is THIS plugin (`pluginId`), which is the correct
    // audit identity for scoped factories. `registry.get` throws a clear
    // error when the ref is unregistered, so a missing service (e.g. a
    // connection store the automation dispatch path needs) fails loudly
    // rather than silently resolving `undefined`.
    getService: <T>(ref: ServiceRef<T>): Promise<T> =>
      deps.registry.get(ref, { pluginId }),
    registerExtensionPoint: ({ ref, create }) => {
      deps.extensionPointManager.registerExtensionPoint({ ref, create, owner: pluginId });
    },
    getExtensionPoint: (ref) => {
      if (registering) {
        throw new Error(
          `Plugin ${pluginId} called env.getExtensionPoint('${ref.id}') from register(). ` +
            `register() only declares (registerInit, registerService, registerExtensionPoint, ` +
            `registerResource, registerCapabilities); contribute from init, where the services ` +
            `your contribution needs exist. Contributions made before the owner is up are buffered.`,
        );
      }
      assertOrderingDeclared({ ref, pluginId, pendingInits });
      return deps.extensionPointManager.getExtensionPoint({
        ref,
        plugin: hostMetadata,
      });
    },
    registerAccessRules: registerAccessRulesFor,
    registerSettings: ({ definition, ...options }) =>
      registerPluginSettings({
        pluginId,
        registry: deps.registry,
        definition,
        options,
      }),
    registerResource: ({ resource, ...options }) =>
      resources.registerResource(resource, options),
    registerCapabilities: (capabilities) => {
      assertCapabilitiesOwnedBy({ pluginId, capabilities });
      resources.noteDeclaredCapabilities(capabilities);
      deps.registeredCapabilities.push(...capabilities);
      rootLogger.debug(
        `   -> Registered ${countLabel({ count: capabilities.length, singular: "capability", plural: "capabilities" })} for ${pluginId}`,
      );
    },
    registerRouter: ({
      router,
      contract,
      version: requestedVersion,
    }: {
      router: Router<AnyContractRouter, RpcContext>;
      contract: AnyContractRouter;
      version?: number;
    }) => {
      const version = registerVersionedRouter({
        routers: deps.pluginRpcRouters,
        contracts: deps.pluginContractRegistry,
        metadata: backendPlugin.metadata,
        router,
        contract,
        version: requestedVersion,
      });
      deps.registerContractAccessRules({ pluginId, contract });
      rootLogger.debug(
        `   -> Registered router and contract for ${pluginId} (v${version})`,
      );
    },
    registerCleanup: (cleanup) => {
      const existing = deps.cleanupHandlers.get(pluginId) || [];
      existing.push(cleanup);
      deps.cleanupHandlers.set(pluginId, existing);
      rootLogger.debug(
        `   -> Registered cleanup handler '${cleanup.name}' for ${pluginId}`,
      );
    },
    registerReadinessCheck: (check) => {
      deps.registerReadinessCheck({ pluginId, check });
    },
    registerShutdownHook: (hook: ShutdownHook) => {
      const existing = deps.shutdownHooks.get(pluginId) || [];
      existing.push(hook);
      deps.shutdownHooks.set(pluginId, existing);
      rootLogger.debug(`   -> Registered shutdown hook '${hook.name}' for ${pluginId}`);
    },
  });

  registering = false;

  // Resources whose rules no declared capability claims get derived defaults.
  resources.finalize();
}

/**
 * An extension point created with `initBeforeConsumersOf` (the queue and cache
 * backends) only works when its contributor initializes BEFORE the consumers of
 * those services, and the host orders inits from `registerInit({ contributes })`.
 * A contributor that forgets `contributes` would be initialized in the wrong
 * order and the manager would run without its backend, so the host refuses the
 * contribution LOUDLY instead of letting it silently misorder.
 */
export function assertOrderingDeclared({
  ref,
  pluginId,
  pendingInits,
}: {
  ref: ExtensionPoint<unknown>;
  pluginId: string;
  pendingInits: readonly Pick<PendingInit, "metadata" | "contributes">[];
}): void {
  if (!ref.initBeforeConsumersOf || ref.initBeforeConsumersOf.length === 0) return;
  const declared = pendingInits.some(
    (pending) =>
      pending.metadata.pluginId === pluginId &&
      (pending.contributes ?? []).some((point) => point.id === ref.id),
  );
  if (declared) return;
  throw new Error(
    `Plugin ${pluginId} contributes to extension point '${ref.id}' without declaring it. ` +
      `Add \`contributes: [<the extension point>]\` to its registerInit(): the host orders ` +
      `this plugin's init before the consumers of ` +
      `${ref.initBeforeConsumersOf.map((service) => `'${service.id}'`).join(", ")}, ` +
      `and without it the contribution would arrive after they started.`,
  );
}

/**
 * Loads all plugins - main orchestration function.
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
   * Optional `pluginId -> on-disk plugin dir` map for manually-loaded
   * plugins. When a manual plugin has an entry here, its Drizzle migrations
   * (in `<dir>/drizzle`) are applied just like a discovered plugin's. The
   * dev server passes the plugin's `CHECKSTACK_DEV_PLUGIN_PATH` here so a
   * scaffolded plugin's tables exist on first boot; without it, manual
   * plugins keep their historical `pluginPath: ""` (migrations skipped).
   */
  manualPluginPaths?: Map<string, string>;
  /** When true, skip filesystem plugin discovery (for testing) */
  skipDiscovery?: boolean;
  deps: PluginLoaderDeps;
}) {
  if (skipDiscovery) {
    rootLogger.debug("⏭️  Plugin discovery skipped (test mode)");
  } else {
    rootLogger.info("🔍 Discovering plugins...");
  }

  // 1. Discover local BACKEND plugins from monorepo using package.json metadata
  let allPlugins: Array<{
    name: string;
    path: string;
    type: string;
    isUninstallable: boolean;
  }> = [];
  let incompatiblePlugins: IncompatiblePlugin[] = [];

  if (!skipDiscovery) {
    const workspaceRoot = path.join(__dirname, "..", "..", "..", "..");
    // Backend plugins drive backend loading. ALSO sync CORE frontend plugins
    // that ship a public MF remote (`checkstack.publicRemote: true`) so the
    // `/assets/plugins/<name>/*` route can serve their built `dist/` to the lean
    // public status-page bundle - without such a `plugins` row the remote 404s.
    // Synced in the SAME call as backend plugins so `syncPluginsToDatabase`'s
    // prune (which deletes local rows absent from the passed list) keeps both.
    // Ordinary core frontend plugins (bundled into the admin app) are NOT synced.
    const localPlugins = [
      ...discoverLocalPlugins({ workspaceRoot, type: "backend" }),
      // Single-package plugins (`checkstack.type: "plugin"`): one row carries
      // the backend (`./backend`) and the frontend remote (`./frontend`).
      ...discoverLocalPlugins({ workspaceRoot, type: "plugin" }),
      ...discoverLocalPlugins({ workspaceRoot, type: "frontend" }).filter(
        (p) => p.publicRemote,
      ),
    ];

    rootLogger.debug(
      `   -> Found ${localPlugins.length} local backend + public-remote frontend plugin(s) in workspace`,
    );
    rootLogger.debug("   -> Discovered plugins:");
    for (const p of localPlugins) {
      rootLogger.debug(`      • ${p.packageName}`);
    }

    // 2. Sync local plugins to database
    await syncPluginsToDatabase({ localPlugins, db: deps.db });

    // 2.4 Host compatibility, BEFORE anything of a runtime plugin is fetched,
    // imported, registered, sorted or migrated. Migrations are forward-only: a
    // plugin refused after its migrations ran would leave a database migrated
    // for a plugin that never loads. An incompatible plugin is dropped from
    // the load set entirely (see `findUnsatisfiedPlugins` for its dependents).
    if (deps.hostVersion) {
      const runtimeRows = await deps.db
        .select()
        .from(plugins)
        .where(eq(plugins.isUninstallable, true));
      incompatiblePlugins = findIncompatiblePlugins({
        rows: runtimeRows,
        hostVersion: deps.hostVersion,
      });
      for (const plugin of incompatiblePlugins) {
        rootLogger.error(`⛔ Skipping plugin ${plugin.name}: ${plugin.message}`);
      }
      if (incompatiblePlugins.length > 0) {
        await deps.onIncompatiblePlugins?.(incompatiblePlugins);
      }
    }
    const skippedNames = new Set(incompatiblePlugins.map((p) => p.name));

    // 2.5 Bootstrap runtime-installed plugins missing from node_modules.
    // For every `is_uninstallable=true` row in `plugins`, ensure the
    // package is installed in the runtime dir. If not, fetch its tarball
    // from `plugin_artifacts` and run `bun install` so the import below
    // resolves. This is what lets a freshly spun replica recover the
    // full plugin set from Postgres alone.
    await bootstrapRuntimePlugins({
      db: deps.db,
      registry: deps.registry,
      skipNames: skippedNames,
    });

    // 3. Load all enabled BACKEND plugins from database
    const enabledRows = await deps.db
      .select()
      .from(plugins)
      .where(
        and(
          eq(plugins.enabled, true),
          inArray(plugins.type, [...BACKEND_PLUGIN_TYPES]),
        ),
      );
    allPlugins = enabledRows.filter((row) => !skippedNames.has(row.name));

    rootLogger.debug(
      `   -> ${allPlugins.length} enabled backend plugins in database:`,
    );
    for (const p of allPlugins) {
      rootLogger.debug(`      • ${p.name}`);
    }
  }

  if (allPlugins.length === 0 && manualPlugins.length === 0) {
    rootLogger.info("ℹ️  No enabled plugins found.");
    return;
  }

  // Phase 1: Load Modules & Register Services
  const pendingInits: PendingInit[] = [];
  const providedBy = new Map<string, string>();
  // The queue manager `env.registerJob` / `env.registerWorker` run on (a core
  // service, registered before any plugin loads).
  let queueManager: QueueManager | undefined;
  try {
    queueManager = await deps.registry.get(coreServices.queueManager, corePluginMetadata);
  } catch {
    // A registry without a queue manager (some tests): jobs cannot be started.
  }

  const loadedBackendPackages: Array<{
    packageName: string;
    metadataPluginId: string;
  }> = [];
  for (const plugin of allPlugins) {
    rootLogger.debug(`🔌 Loading module ${plugin.name}...`);

    try {
      const pluginModule = await importBackendModule({
        name: plugin.name,
        path: plugin.path,
        type: plugin.type,
        runtimeInstalled: plugin.isUninstallable,
      });

      const backendPlugin: BackendPlugin = pluginModule.default;
      // A runtime-installed plugin never resolves a host service.
      if (plugin.isUninstallable && backendPlugin?.metadata?.pluginId) {
        deps.registry.denyHostServices({
          pluginId: backendPlugin.metadata.pluginId,
        });
      }
      await registerPlugin({
        backendPlugin,
        pluginPath: plugin.path,
        pluginName: plugin.name,
        pendingInits,
        providedBy,
        deps,
        queueManager,
      });
      const metadataPluginId = backendPlugin?.metadata?.pluginId;
      if (metadataPluginId) {
        loadedBackendPackages.push({
          packageName: plugin.name,
          metadataPluginId,
        });
      }
    } catch (error) {
      rootLogger.error(`❌ Failed to load module for ${plugin.name}:`, error);
      rootLogger.error(`   Expected path: ${plugin.path}`);
      throw new Error(`Failed to load plugin ${plugin.name}`, { cause: error });
    }
  }

  // Persist which metadata plugin id each package registered under: uninstall
  // tears down and deletes by it (a package name keys nothing in-process).
  await deps.onBackendPluginsLoaded?.(loadedBackendPackages);

  // Phase 1.5: Register manual plugins
  for (const backendPlugin of manualPlugins) {
    const manualPath = manualPluginPaths?.get(backendPlugin.metadata.pluginId);
    await registerPlugin({
      backendPlugin,
      // Decides first-party-ness, exactly as for a discovered plugin: without
      // it the platform plugins the dev server co-loads count as third-party.
      pluginName: manualPath
        ? readPackageName({ packageDir: manualPath })
        : undefined,
      // Use the supplied dir (dev server passes the plugin's path so its
      // migrations run); fall back to "" for manual plugins without one.
      pluginPath: manualPath ?? "",
      pendingInits,
      providedBy,
      deps,
      queueManager,
    });
  }

  // Phase 1.6: drop the plugins that need a skipped (incompatible) plugin,
  // before the sort and the migration pass, so no plugin is migrated into a
  // platform it cannot run on.
  if (incompatiblePlugins.length > 0) {
    const unsatisfied = findUnsatisfiedPlugins({
      pendingInits,
      providedBy,
      isServiceAvailable: (ref) => deps.registry.has(ref),
      missingPluginIds: new Set(
        incompatiblePlugins.flatMap((p) => (p.pluginId ? [p.pluginId] : [])),
      ),
    });
    for (const { pluginId, message } of unsatisfied) {
      rootLogger.error(`⛔ Skipping plugin ${pluginId}: ${message}`);
      discardRegisteredPlugin({ pluginId, pendingInits, providedBy, deps });
    }
    if (unsatisfied.length > 0) {
      await deps.onIncompatiblePlugins?.(
        unsatisfied.map(({ pluginId, message }) => ({
          name: pluginId,
          pluginId,
          message,
        })),
      );
    }
  }

  // Phase 2: Initialize Plugins (Topological Sort)
  //
  // Done in two passes over the topologically-sorted plugins:
  //   Pass 1 - run EVERY plugin's migrations.
  //   Pass 2 - resolve deps + run EVERY plugin's init().
  // Splitting the passes guarantees no plugin's init() (which may start
  // background DB work - queue consumers, sweepers, reactive-entity/event
  // wiring) is running while another plugin is still migrating. That
  // interleaving is what could divert a migration onto a pooled connection
  // without the plugin's search_path. `runPluginMigrations` pins a connection
  // too, so each measure is independently sufficient; together they make boot
  // robust regardless of what touches the pool.
  const logger = await deps.registry.get(coreServices.logger, corePluginMetadata);
  // Plugin clients (`registerInit({ clients })`) order the provider first and
  // fail the boot on a required client of a plugin that is not installed.
  const installedPluginIds = new Set([
    ...pendingInits.map((p) => p.metadata.pluginId),
    ...deps.pluginMetadataRegistry.keys(),
  ]);
  const softEdges = collectClientEdges({
    plugins: pendingInits.map((p) => ({
      pluginId: p.metadata.pluginId,
      clients: p.clients,
    })),
    knownPluginIds: installedPluginIds,
  });
  const sortedIds = sortPlugins({
    pendingInits,
    providedBy,
    logger,
    softEdges,
  });
  rootLogger.debug(`✅ Initialization Order: ${sortedIds.join(" -> ")}`);
  deps.onInitOrder?.(sortedIds);

  // Register /api/* (oRPC wire format) and /rest/* (REST/OpenAPI shape) routes
  // BEFORE plugin initialization. Both routes share the same plugin RPC routers
  // and per-request context; they differ only in how the handler decodes the
  // request and matches it to a procedure.
  const apiHandler = createApiRouteHandler({
    registry: deps.registry,
    pluginRpcRouters: deps.pluginRpcRouters,
    pluginHttpHandlers: deps.pluginHttpHandlers,
    pluginMetadataRegistry: deps.pluginMetadataRegistry,
  });
  registerApiRoute(rootRouter, apiHandler);

  const restHandler = createRestRouteHandler({
    registry: deps.registry,
    pluginRpcRouters: deps.pluginRpcRouters,
    pluginMetadataRegistry: deps.pluginMetadataRegistry,
  });
  registerRestRoute(rootRouter, restHandler);

  // Routes are now registered on the root router. Signal readiness so the
  // server can stop blocking incoming requests in `waitForInit()`. We open
  // the gate here (BEFORE Phase 2 / Phase 3) so that:
  //   - the static module-load endpoints (/api/plugins, /api/about, …) stop
  //     hanging behind the boot gate;
  //   - cross-plugin RPC calls made from `afterPluginsReady` can self-loop
  //     through the HTTP server without deadlocking on init completion.
  // Plugin RPC routers come online incrementally as each plugin's Phase 2
  // init runs; requests targeting a not-yet-initialized plugin fall through
  // to the api-router's "Plugin metadata not found" 500, which is the
  // pre-existing behavior and is preferable to a multi-second hang.
  deps.onApiRouteRegistered?.();

  // Phase 2, pass 1: run every plugin's migrations BEFORE any plugin init.
  for (const id of sortedIds) {
    const p = pendingInits.find((x) => x.metadata.pluginId === id)!;

    try {
      /**
       * =======================================================================
       * PLUGIN MIGRATIONS WITH SCHEMA ISOLATION
       * =======================================================================
       *
       * Each plugin's database objects live in a dedicated PostgreSQL schema
       * (e.g., "plugin_maintenance", "plugin_healthcheck"). This isolation is
       * achieved through PostgreSQL's `search_path` mechanism.
       *
       * ## Why SET search_path is Required for Migrations
       *
       * Drizzle's `migrate()` function reads SQL files and executes them directly.
       * These SQL files contain unqualified table names like:
       *
       *   ALTER TABLE "maintenances" ADD COLUMN "foo" boolean;
       *
       * Without setting search_path, PostgreSQL defaults to the `public` schema,
       * causing "relation does not exist" errors since the tables are actually in
       * the plugin's schema (e.g., `plugin_maintenance.maintenances`).
       *
       * ## Why a pinned connection (not a session-level SET on the pool)
       *
       * The migration `search_path` MUST be set on the exact connection the
       * migration statements run on. Setting it at the session level on the
       * shared `adminPool` does not achieve that: `migrate()` runs all pending
       * migrations inside its own transaction, which a `pg.Pool` may service on
       * a *different* physical connection than the `SET` ran on. The migration
       * SQL would then execute against `public`.
       *
       * `runPluginMigrations()` therefore checks out ONE dedicated client from
       * the pool, sets `search_path` on it, and binds the migrator to that same
       * client - the same connection-affinity pattern the advisory-lock service
       * uses (see `advisory-lock.ts`). The bug this prevents is invisible on a
       * fresh database (every object is created in one transaction, so
       * unqualified references still resolve) but breaks UPGRADES: a new
       * migration that references an enum an earlier migration created in the
       * plugin schema fails with `type "..." does not exist`.
       *
       * ## Why This Doesn't Affect Runtime Queries
       *
       * After migrations complete, plugins receive their database via
       * `createScopedDb()` which wraps every query in a transaction with
       * `SET LOCAL search_path`. This ensures runtime queries always use the
       * correct schema.
       *
       * @see runPluginMigrations in ../utils/run-plugin-migrations.ts
       * @see createScopedDb in ../utils/scoped-db.ts for runtime query isolation
       * @see getPluginSchemaName in @checkstack/drizzle-helper for schema naming
       * =======================================================================
       */

      // Run Migrations
      // Skip migrations for manual test plugins (no plugin path) - see comment above
      const migrationsFolder = p.pluginPath
        ? path.join(p.pluginPath, "drizzle")
        : undefined;
      const migrationsSchema = getPluginSchemaName(p.metadata.pluginId);
      // A renamed plugin takes its old schema and settings over FIRST: the
      // migrations below would create a new, empty schema next to it.
      await adoptPreviousPluginData({
        pool: adminPool,
        metadata: p.metadata,
        installedPluginIds: new Set(deps.pluginMetadataRegistry.keys()),
        logger: rootLogger,
      });
      if (migrationsFolder && fs.existsSync(migrationsFolder)) {
        // Strip "public". schema references in a temp COPY of the folder;
        // the plugin's own files are never rewritten.
        const runtime = prepareRuntimeMigrationsFolder({ migrationsFolder });
        try {
          rootLogger.debug(
            `   -> Running migrations for ${p.metadata.pluginId} from ${migrationsFolder}`,
          );

          // Run on a single pinned connection so the search_path we set is the
          // one the migration statements actually execute under.
          await runPluginMigrations({
            pool: adminPool,
            migrationsFolder: runtime.folder,
            migrationsSchema,
          });
        } catch (error) {
          rootLogger.error(
            `❌ Failed migration of plugin ${p.metadata.pluginId}:`,
            error,
          );
          throw new Error(`Failed to migrate plugin ${p.metadata.pluginId}`, {
            cause: error,
          });
        } finally {
          runtime.cleanup();
        }
      } else {
        rootLogger.debug(
          `   -> No migrations found for ${p.metadata.pluginId} (skipping)`,
        );
      }
    } catch (error) {
      rootLogger.error(
        `❌ Critical error loading plugin ${p.metadata.pluginId}:`,
        error,
      );
      throw new Error(`Critical error loading plugin ${p.metadata.pluginId}`, {
        cause: error,
      });
    }
  }

  const resolveClientsFor = async ({ p }: { p: PendingInit }) =>
    resolveClients({
      clients: p.clients,
      installedPluginIds,
      rpcClient: await deps.registry.get(coreServices.rpcClient, p.metadata),
    });

  // Phase 2, pass 2: initialize plugins in topological order. Every plugin -
  // and therefore every dependency - is fully migrated by now, so an init()
  // can assume all plugin schemas exist.
  for (const id of sortedIds) {
    const p = pendingInits.find((x) => x.metadata.pluginId === id)!;
    rootLogger.info(`🚀 Initializing ${p.metadata.pluginId}...`);

    try {
      // Resolve Dependencies
      const resolvedDeps: Record<string, unknown> = {};
      for (const [key, ref] of Object.entries(p.deps)) {
        resolvedDeps[key] = await deps.registry.get(
          ref as ServiceRef<unknown>,
          p.metadata,
        );
      }

      // Inject Schema-aware Database if schema is provided
      if (p.schema) {
        const assignedSchema = getPluginSchemaName(p.metadata.pluginId);
        resolvedDeps["database"] = createScopedDb(deps.db, assignedSchema);
      }

      // Typed clients of other plugins (`registerInit({ clients })`).
      resolvedDeps["clients"] = await resolveClientsFor({ p });

      try {
        p.initResult = await p.init(resolvedDeps);
        rootLogger.debug(`   -> Initialized ${p.metadata.pluginId}`);
      } catch (error) {
        rootLogger.error(
          `❌ Failed to initialize ${p.metadata.pluginId}:`,
          error,
        );
        throw new Error(`Failed to initialize plugin ${p.metadata.pluginId}`, {
          cause: error,
        });
      }
    } catch (error) {
      rootLogger.error(
        `❌ Critical error loading plugin ${p.metadata.pluginId}:`,
        error,
      );
      throw new Error(`Critical error loading plugin ${p.metadata.pluginId}`, {
        cause: error,
      });
    }
  }

  // Emit pluginInitialized hooks for all plugins after Phase 2 completes
  // (EventBus is now available)
  const eventBus = await deps.registry.get(hostServices.eventBus, corePluginMetadata);
  /**
   * Boot-time hook policy for `pluginInitialized`: HALT on subscriber
   * failure.
   *
   * Rationale: `pluginInitialized` fires immediately after a plugin's
   * Phase 2 `init()` resolves. A throwing subscriber here means a
   * structural problem with that plugin's startup (a downstream
   * consumer never got the chance to wire itself against the freshly
   * initialized plugin). Continuing past such a failure would leave
   * the platform running in a half-wired state — surfacing it during
   * boot is safer than discovering the missing wiring at request time.
   *
   * Matches the `afterPluginsReady` failure handling below (log +
   * rethrow with a clearer message naming the failing plugin).
   *
   * See `docs/src/content/docs/backend/plugin-hook-policy.md`.
   */
  for (const p of pendingInits) {
    try {
      await eventBus.emit({
        hook: coreHooks.pluginInitialized,
        payload: {
          pluginId: p.metadata.pluginId,
        },
      });
    } catch (error) {
      rootLogger.error(
        `❌ pluginInitialized hook subscriber threw for ${p.metadata.pluginId}; halting boot to avoid an inconsistent platform state:`,
        error,
      );
      throw new Error(
        `Failed pluginInitialized hook for plugin ${p.metadata.pluginId}`,
        { cause: error },
      );
    }
  }

  // Phase 2.5: Validate that all access rules used in contracts are registered
  // This catches bugs where access rules are used in procedures but not added to
  // the plugin's accessRules registration array.
  rootLogger.debug("🔍 Validating access rules in contracts...");
  const registeredRuleIds = new Set(
    deps.registeredAccessRules.map((r) => r.id),
  );
  const validationErrors: string[] = [];

  for (const [pluginId, contract] of deps.pluginContractRegistry) {
    validateContractAccessRules({
      pluginId,
      contract,
      registeredRuleIds,
      validationErrors,
    });
    // Catch silently-ignored team-scoping misconfig: a per-proc instanceAccess
    // that names more than one mode (the middleware would silently honor only
    // one and ignore the rest) or none at all.
    validateContractInstanceAccess({
      pluginId,
      contract,
      validationErrors,
    });
    validateContractInputBounds({ pluginId, contract, validationErrors });
  }

  if (validationErrors.length > 0) {
    rootLogger.error("❌ Contract validation failed:");
    for (const error of validationErrors) {
      rootLogger.error(`   • ${error}`);
    }
    throw new Error(`Contract validation failed:\n${validationErrors.join("\n")}`);
  }
  rootLogger.debug("✅ Contract access rules and instanceAccess are valid");

  await deps.onPluginsInitialized?.();

  // Phase 3: Run afterPluginsReady callbacks
  rootLogger.debug("🔄 Running afterPluginsReady callbacks...");

  // Emit access rule registration hooks at start of Phase 3
  // (EventBus already retrieved above, all plugins can receive notifications)
  const accessRulesByPlugin = new Map<string, AccessRule[]>();
  for (const rule of deps.registeredAccessRules) {
    // Keep `pluginId` on the rule (required AccessRule field); use it only to
    // group. The rule's `id` is already fully-qualified.
    const { pluginId } = rule;
    if (!accessRulesByPlugin.has(pluginId)) {
      accessRulesByPlugin.set(pluginId, []);
    }
    accessRulesByPlugin.get(pluginId)!.push(rule);
  }
  /**
   * Boot-time hook policy for `accessRulesRegistered`: CONTINUE on
   * subscriber failure, escalate the log to `error`.
   *
   * Rationale: this hook drives downstream consumers that mirror
   * access-rule registrations into their own stores (e.g. an
   * access-rule sync worker that hydrates a DB cache). A single
   * misbehaving subscriber here MUST NOT be allowed to block the
   * entire platform from booting — that would let one buggy plugin
   * DOS every other plugin on the same instance.
   *
   * We deliberately diverge from the `pluginInitialized` policy
   * because the failure mode is operational (a downstream's cache is
   * stale until it recovers), not structural (the platform itself is
   * fully wired even if a subscriber threw). Boot continues, the
   * loud `error` log surfaces the breakage to operators, and the
   * subscriber's owning plugin can implement its own retry / repair.
   *
   * See `docs/src/content/docs/backend/plugin-hook-policy.md`.
   */
  let accessRulesHookFailures = 0;
  for (const [pluginId, accessRules] of accessRulesByPlugin) {
    try {
      await eventBus.emit({
        hook: coreHooks.accessRulesRegistered,
        payload: {
          pluginId,
          accessRules,
        },
      });
    } catch (error) {
      accessRulesHookFailures += 1;
      rootLogger.error(
        `❌ accessRulesRegistered hook subscriber threw for ${pluginId}; continuing boot (a single misbehaving plugin must not block the platform). Downstream consumers may have a stale view of this plugin's access rules until they recover:`,
        error,
      );
    }
  }
  deps.onAccessRulesAnnounced?.();
  if (accessRulesHookFailures > 0) {
    rootLogger.error(
      `❌ ${accessRulesHookFailures} accessRulesRegistered hook subscriber(s) failed during boot. Platform continued but downstream access-rule consumers may be stale.`,
    );
  }
  // Every plugin has initialized, so the queue backends and every consumer
  // group are known: start the jobs and workers plugins registered.
  for (const id of sortedIds) {
    await pendingInits
      .find((x) => x.metadata.pluginId === id)!
      .jobs?.activate();
  }

  // Run afterPluginsReady in topologically-sorted order, matching Phase
  // 2 init order. Iterating `pendingInits` directly would use registration
  // order, which races dependency chains: a plugin's afterPluginsReady may
  // call RPCs of the plugins it depends on, which must already be ready.
  for (const id of sortedIds) {
    const p = pendingInits.find((x) => x.metadata.pluginId === id)!;
    const subscribeUserDeleted = createUserDeletedSubscriber({
      pluginId: p.metadata.pluginId,
      handlers: p.userDeletedHandlers ?? [],
      eventBus,
      db: deps.db,
      track: (unsubscribe) =>
        deps.trackHookSubscription?.({
          pluginId: p.metadata.pluginId,
          unsubscribe,
        }),
    });
    subscribeUserDeleted();
    if (p.afterPluginsReady) {
      try {
        const resolvedDeps: Record<string, unknown> = {};
        for (const [key, ref] of Object.entries(p.deps)) {
          resolvedDeps[key] = await deps.registry.get(
            ref as ServiceRef<unknown>,
            p.metadata,
          );
        }

        if (p.schema) {
          const assignedSchema = getPluginSchemaName(p.metadata.pluginId);
          resolvedDeps["database"] = createScopedDb(deps.db, assignedSchema);
        }

        resolvedDeps["clients"] = await resolveClientsFor({ p });

        const eventBus = await deps.registry.get(hostServices.eventBus, corePluginMetadata);
        await p.afterPluginsReady(
          buildAfterPluginsReadyContext({
            resolvedDeps,
            initResult: p.initResult,
            eventBus,
            pluginId: p.metadata.pluginId,
            track: (unsubscribe) =>
              deps.trackHookSubscription?.({
                pluginId: p.metadata.pluginId,
                unsubscribe,
              }),
            onSubscribeError: (error) =>
              rootLogger.error(
                `Hook subscription failed for ${p.metadata.pluginId}:`,
                error,
              ),
          }),
        );
        // A cleanup registered from afterPluginsReady subscribes now.
        subscribeUserDeleted();
        // A job registered from afterPluginsReady starts now.
        await p.jobs?.activate();
        rootLogger.debug(
          `   -> ${p.metadata.pluginId} afterPluginsReady complete`,
        );
      } catch (error) {
        rootLogger.error(
          `❌ Failed afterPluginsReady for ${p.metadata.pluginId}:`,
          error,
        );
        throw new Error(
          `Failed afterPluginsReady for plugin ${p.metadata.pluginId}`,
          {
            cause: error,
          },
        );
      }
    }
  }
  rootLogger.debug("✅ All afterPluginsReady callbacks complete");

  // Every plugin is settled: tell the subscribers that were waiting for that.
  try {
    await eventBus.emitLocal({ hook: coreHooks.pluginsReady, payload: {} });
    // Every listener exists now: start relaying the transactional outbox.
    eventBus.startOutboxRelay?.();
  } catch (error) {
    rootLogger.error("❌ pluginsReady hook subscriber threw:", error);
    throw new Error("Failed pluginsReady hook", { cause: error });
  }
}

/**
 * Validate that all access rules used in a contract are registered with the plugin system.
 * Recursively traverses the contract to find all procedures and their access metadata.
 */
export function validateContractAccessRules({
  pluginId,
  contract,
  registeredRuleIds,
  validationErrors,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  registeredRuleIds: Set<string>;
  validationErrors: string[];
}): void {
  for (const [procedureName, procedure] of Object.entries(
    contract as Record<string, unknown>,
  )) {
    if (!procedure || typeof procedure !== "object") continue;

    // Check if this is a procedure with oRPC metadata
    const orpcData = (procedure as Record<string, unknown>)["~orpc"] as
      | { meta?: { access?: Array<{ id: string; pluginId?: string }> } }
      | undefined;

    if (orpcData?.meta?.access) {
      for (const accessRule of orpcData.meta.access) {
        // Qualified by the rule's OWNING plugin: a contract may reference another
        // plugin's registered rule.
        const qualifiedId = `${accessRule.pluginId ?? pluginId}.${accessRule.id}`;
        if (!registeredRuleIds.has(qualifiedId)) {
          validationErrors.push(
            `Plugin "${pluginId}" procedure "${procedureName}" uses unregistered access rule "${accessRule.id}" (qualified: "${qualifiedId}"). ` +
              `Add it to the plugin's accessRules registration array.`,
          );
        }
      }
    }
  }
}

/**
 * Registration-time input-bounds audit: every string and array in a contract
 * procedure's input must carry a `.max()` so no endpoint accepts an unbounded
 * payload. Runs in development and test (`NODE_ENV !== "production"`) like
 * `enforceConfigBounds`; production skips it because the check is static and
 * `bun run check:input-bounds` already enforces it in CI.
 */
export function validateContractInputBounds({
  pluginId,
  contract,
  validationErrors,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  validationErrors: string[];
}): void {
  if (process.env.NODE_ENV === "production") return;
  for (const { procedure, issue } of auditContractInputBounds({ contract })) {
    validationErrors.push(
      `Plugin '${pluginId}' procedure '${procedure}' input is unbounded: ${issue}`,
    );
  }
}

/**
 * Boot-time guard for per-procedure `instanceAccess` (team-scoping) wiring.
 *
 * `instanceAccess` is a discriminated union (`by`), so the TYPE system already
 * guarantees exactly one well-formed mode per procedure and (through `proc()`)
 * that a procedure using a team-scopable rule declares one. What a type cannot
 * check is checked here, against the live contract:
 *
 * - every INPUT-derived path (`id.param`, `object.typeParam/idParam`,
 *   `bulk.idsParam`, `create.teamIdParam` / `create.parent.idParam`,
 *   `parent.idParam`) exists in the procedure's input schema. The middleware
 *   fails CLOSED when a path does not resolve, so a typo would deny every call;
 *   this surfaces it at boot instead of in production.
 * - a `listFilter` procedure names exactly ONE access rule (the handler
 *   receives one read scope).
 *
 * (Pure function over the contract; exported for unit testing.)
 */
export function validateContractInstanceAccess({
  pluginId,
  contract,
  validationErrors,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  validationErrors: string[];
}): void {
  type ProcMeta = {
    instanceAccess?: InstanceAccess;
    access?: ReadonlyArray<unknown>;
  };

  for (const [procedureName, procedure] of Object.entries(
    contract as Record<string, unknown>,
  )) {
    if (!procedure || typeof procedure !== "object") continue;
    const orpcData = (procedure as Record<string, unknown>)["~orpc"] as
      | { meta?: ProcMeta; inputSchema?: unknown }
      | undefined;
    const ia = orpcData?.meta?.instanceAccess;
    if (!ia) continue;

    const pathCtx = {
      pluginId,
      procedureName,
      inputSchema: orpcData?.inputSchema,
      validationErrors,
    };

    switch (ia.by) {
      case "id": {
        flagMissingInputPath({ ...pathCtx, configKey: "param", path: ia.param });
        break;
      }
      case "object": {
        flagMissingInputPath({ ...pathCtx, configKey: "typeParam", path: ia.typeParam });
        flagMissingInputPath({ ...pathCtx, configKey: "idParam", path: ia.idParam });
        break;
      }
      case "bulk": {
        flagMissingInputPath({ ...pathCtx, configKey: "idsParam", path: ia.idsParam });
        break;
      }
      case "create": {
        flagMissingInputPath({
          ...pathCtx,
          configKey: "teamIdParam",
          path: ia.teamIdParam ?? "teamId",
        });
        if (ia.parent) {
          flagMissingInputPath({
            ...pathCtx,
            configKey: "parent.idParam",
            path: ia.parent.idParam,
          });
        }
        break;
      }
      case "parent": {
        flagMissingInputPath({ ...pathCtx, configKey: "idParam", path: ia.idParam });
        break;
      }
      case "listFilter": {
        const ruleCount = orpcData?.meta?.access?.length ?? 0;
        if (ruleCount !== 1) {
          validationErrors.push(
            `Plugin "${pluginId}" procedure "${procedureName}" declares instanceAccess ` +
              `{ by: "listFilter" } with ${countLabel({ count: ruleCount, singular: "access rule" })}; it needs exactly one ` +
              `(the handler receives a single read scope).`,
          );
        }
        break;
      }
      default: {
        break;
      }
    }
  }
}

/**
 * Push a validation error when an instanceAccess input path does not exist in
 * the procedure's input schema. Module-scoped (not nested in the loop) so the
 * closure isn't re-created per procedure.
 */
function flagMissingInputPath({
  pluginId,
  procedureName,
  inputSchema,
  configKey,
  path,
  validationErrors,
}: {
  pluginId: string;
  procedureName: string;
  inputSchema: unknown;
  configKey: string;
  path: string;
  validationErrors: string[];
}): void {
  if (resolveZodInputPath(inputSchema, path) === "missing") {
    validationErrors.push(
      `Plugin "${pluginId}" procedure "${procedureName}" instanceAccess.${configKey} ` +
        `"${path}" does not exist in the procedure's input schema. The auth ` +
        `middleware resolves the value from the input, so it would never match — ` +
        `idParam fails closed (denies every call) and create paths silently skip ` +
        `ownership/parent gating. Fix the path or add the field to the input.`,
    );
  }
}

/**
 * Resolve whether a dot-notation input path is reachable inside a zod input
 * schema. Returns "present" when the full path resolves, "missing" when an
 * object shape definitively lacks a segment, and "unknown" when the schema
 * cannot be introspected (non-object, union, record, transform, ...) so the
 * caller skips it rather than emitting a false-positive boot error.
 */
function resolveZodInputPath(
  schema: unknown,
  path: string,
): "present" | "missing" | "unknown" {
  let current: unknown = schema;
  for (const segment of path.split(".")) {
    current = unwrapZodWrappers(current);
    if (!(current instanceof z.ZodObject)) return "unknown";
    const shape = current.shape as Record<string, unknown>;
    if (!(segment in shape)) return "missing";
    current = shape[segment];
  }
  return "present";
}

/**
 * Peel shape-preserving zod wrappers (optional, nullable, default) so a path
 * lookup sees the underlying object. Unknown wrappers fall through unchanged
 * and resolve to "unknown" at the object check above.
 */
function unwrapZodWrappers(schema: unknown): unknown {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault
  ) {
    current =
      current instanceof z.ZodDefault
        ? current.def.innerType
        : current.unwrap();
  }
  return current;
}

/**
 * Undo what `registerPlugin` recorded for a plugin that will not load, so it
 * is neither migrated nor initialized and leaves no router, rule or metadata
 * behind. Memory only.
 */
function discardRegisteredPlugin({
  pluginId,
  pendingInits,
  providedBy,
  deps,
}: {
  pluginId: string;
  pendingInits: PendingInit[];
  providedBy: Map<string, string>;
  deps: PluginLoaderDeps;
}): void {
  const index = pendingInits.findIndex((p) => p.metadata.pluginId === pluginId);
  if (index !== -1) pendingInits.splice(index, 1);
  for (const [serviceId, provider] of providedBy) {
    if (provider === pluginId) providedBy.delete(serviceId);
  }
  deregisterVersionedRouters({
    routers: deps.pluginRpcRouters,
    contracts: deps.pluginContractRegistry,
    pluginId,
  });
  deps.pluginHttpHandlers.delete(pluginId);
  deps.pluginMetadataRegistry.delete(pluginId);
  deps.pluginPaths?.delete(pluginId);
  deps.cleanupHandlers.delete(pluginId);
  deps.shutdownHooks.delete(pluginId);
  const keepRules = deps.registeredAccessRules.filter(
    (rule) => rule.pluginId !== pluginId,
  );
  deps.registeredAccessRules.splice(
    0,
    deps.registeredAccessRules.length,
    ...keepRules,
  );
  const keepCapabilities = deps.registeredCapabilities.filter(
    (capability) => capability.pluginId !== pluginId,
  );
  deps.registeredCapabilities.splice(
    0,
    deps.registeredCapabilities.length,
    ...keepCapabilities,
  );
}

/**
 * Fresh-instance bootstrap.
 *
 * Walks every `is_uninstallable=true` row in the `plugins` table and ensures
 * the corresponding package is installed under the runtime dir. Missing
 * packages are recovered from `plugin_artifacts` (bytea) and installed with
 * `bun install --no-save --ignore-scripts`. Once this returns, the normal
 * `pluginModule = await import(...)` in Phase 1 below resolves.
 */
async function bootstrapRuntimePlugins({
  db,
  registry,
  skipNames,
}: {
  db: SafeDatabase<Record<string, unknown>>;
  registry: ServiceRegistry;
  /** Rows refused for host incompatibility: nothing of them is fetched or installed. */
  skipNames: ReadonlySet<string>;
}): Promise<void> {
  const installerRegistry = await registry
    .get(hostServices.pluginInstallerRegistry, corePluginMetadata)
    .catch(() => {});
  const artifactStore = await registry
    .get(hostServices.pluginArtifactStore, corePluginMetadata)
    .catch(() => {});
  if (!installerRegistry || !artifactStore) {
    rootLogger.debug(
      "   -> Skipping runtime plugin bootstrap (services not registered)",
    );
    return;
  }

  const remoteRows = await db
    .select()
    .from(plugins)
    .where(eq(plugins.isUninstallable, true));

  for (const row of remoteRows) {
    if (!row.path || skipNames.has(row.name)) continue;
    if (!needsRuntimeInstall({ pkgDir: row.path, version: row.version })) {
      rootLogger.debug(`   -> ${row.name} already present, skipping bootstrap`);
      continue;
    }
    rootLogger.info(
      `🔌 Bootstrapping runtime plugin from artifact store: ${row.name}@${row.version}`,
    );
    const artifact = await artifactStore.fetch({
      pluginName: row.name,
      version: row.version,
    });
    if (!artifact) {
      rootLogger.warn(
        `   -> No artifact for ${row.name}@${row.version} — skipping. Re-install from the original source.`,
      );
      continue;
    }
    // Fail-closed integrity re-verification at boot. A tamper mismatch must
    // refuse to load THIS plugin without crashing the whole boot, so we
    // catch+skip rather than letting it propagate.
    try {
      await verifyAndBackfillArtifactDigest({
        db,
        pluginName: row.name,
        tarball: artifact.tarball,
        recordedDigest: row.installedDigest,
      });
    } catch (error) {
      rootLogger.error(
        `   -> 🚨 Integrity verification FAILED for ${row.name}@${row.version}; refusing to load it. ${extractErrorMessage(error)}`,
      );
      continue;
    }
    const allowInstallScripts =
      (row.metadata as { checkstack?: { allowInstallScripts?: boolean } })
        ?.checkstack?.allowInstallScripts === true;
    await installerRegistry.forSource("npm").installFromArtifact({
      tarball: artifact.tarball,
      pluginName: row.name,
      allowInstallScripts,
    });
  }
}
