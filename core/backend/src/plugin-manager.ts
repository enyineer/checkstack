import { createScopedCache } from "@checkstack/cache-api";
import { corePluginMetadata } from "@checkstack/common";
import { hostServices } from "@checkstack/backend-api/host";
import type { VerificationServiceImpl } from "./services/verification-service";
import { bodyLimitFor } from "./plugin-manager/http-body-limits";
import { topLevelBodyLimit } from "./plugin-manager/top-level-handlers";
import type { Hono } from "hono";
import { matchWellKnownHandler } from "./plugin-manager/well-known";
import path from "node:path";
import fs from "node:fs";
import { adminPool, db } from "./db";
import { ServiceRegistry } from "./services/service-registry";
import type { CleanupHandler } from "@checkstack/backend-api";
import { registerPluginSettings } from "./plugin-manager/settings-registry";
import { eraseInit } from "./plugin-manager/types";
import type { WebSocketRouteStoreImpl } from "./services/ws-route-registry";
import {
  registerPluginReadinessCheck,
  type CoreReadinessRegistry,
} from "./services/readiness-registry";
import {
  ObservableContractMap,
  type VersionedContract,
} from "./services/contract-registry";
import {
  registerVersionedRouter,
  deregisterVersionedRouters,
} from "./plugin-manager/versioned-router";
import {
  BackendPlugin,
  ServiceRef,
  ExtensionPoint,
  type ExtensionPointFactory,
  type ExtensionPointListing,
  coreServices,
  coreHooks,
  HookUnsubscribe,
  type ShutdownHook,
  unregisterAllRegistriesByOwner,
} from "@checkstack/backend-api";
import { systemClock, type ShutdownClock } from "./shutdown/run-with-timeout";
import {
  runPluginShutdown,
  type PluginShutdownResult,
} from "./shutdown/plugin-shutdown";
import type { AnyContractRouter } from "@orpc/contract";
import { newOwnedContractRules } from "./plugin-manager/contract-access-rules";
import {
  buildAfterPluginsReadyContext,
  settleSubscriptions,
} from "./plugin-manager/plugin-on-hook";
import type {
  AccessRule,
  CapabilityDefinition,
  PluginMetadata,
  ProcedureMetadata,
} from "@checkstack/common";
import { extractErrorMessage, hasBackendPart } from "@checkstack/common";
import { importBackendModule } from "./plugin-manager/backend-module";

// Extracted modules
import { assertCapabilitiesOwnedBy } from "./plugin-manager/capability-registration";
import { registerCoreServices } from "./plugin-manager/core-services";
import { createResourceRegistrar } from "./plugin-manager/resource-registration";
import { createExtensionPointManager } from "./plugin-manager/extension-points";
import { loadPlugins as loadPluginsImpl } from "./plugin-manager/plugin-loader";
import {
  findIncompatiblePlugins,
  type IncompatiblePlugin,
} from "./plugin-manager/host-compatibility";
import { RELEASE_VERSION } from "./generated/release-version";
import { rootLogger } from "./logger";
import type { PluginEventRecorder } from "./services/plugin-event-recorder";
import { installBundleFromArtifacts } from "./services/plugin-installers/install-from-tarball";
import { verifyAndBackfillArtifactDigest } from "./services/plugin-installers/reload-verification";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { prepareRuntimeMigrationsFolder } from "./utils/strip-public-schema";
import { hasFrontendRemote } from "./services/frontend-lifecycle-signals";
import { runPluginMigrations } from "./utils/run-plugin-migrations";
import {
  adoptPreviousPluginData,
  listPluginDataConflicts,
  resolvePluginDataConflict,
  type PluginDataConflict,
} from "./utils/adopt-previous-plugin-data";
import { createScopedDb } from "./utils/scoped-db";
import {
  createPluginJobs,
  type PluginJobs,
} from "./plugin-manager/plugin-jobs";
import {
  metadataPluginIdsForPackages,
  resolveMetadataPluginId,
  teardownPluginInProcess,
} from "./plugin-manager/plugin-teardown";
import { resolveClients, collectClientEdges } from "./plugin-manager/plugin-clients";
import {
  createUserDeletedSubscriber,
  type UserDeletedHandler,
} from "./plugin-manager/plugin-user-deleted";
import {
  needsRuntimeInstall,
  removeRuntimePackage,
  runtimePackageDir,
} from "./services/plugin-installers/runtime-package-dir";

/**
 * Collect the qualified ids (`{pluginId}.{ruleId}`) of access rules an ANONYMOUS
 * caller can actually use: a rule is included iff at least one procedure that
 * requires it has `userType: "public"` (the only userType where the anonymous
 * role's rules are consulted). Pure + exported for unit testing.
 */
export function collectAnonymousUsableRuleIds(
  contracts: Iterable<unknown>,
): string[] {
  const usable = new Set<string>();
  for (const contract of contracts) {
    for (const procedure of Object.values(
      contract as Record<string, unknown>,
    )) {
      const meta = (
        procedure as { ["~orpc"]?: { meta?: ProcedureMetadata } } | undefined
      )?.["~orpc"]?.meta;
      if (meta?.userType !== "public") continue;
      for (const rule of meta.access ?? []) {
        usable.add(`${rule.pluginId}.${rule.id}`);
      }
    }
  }
  return [...usable];
}

/**
 * A team-scopable resource kind, derived from the contracts: any procedure
 * whose access rule carries `instanceAccess` contributes its `{pluginId}.{resource}`
 * type. `createCapable` is true when at least one procedure for that type opts
 * into create-mode (`instanceAccess: { by: "create" }`), i.e. a team can be granted the
 * authority to create resources of this type. Used by the teams admin UI to
 * enumerate the resource types it can manage create-capability grants for.
 */
export interface ResourceKind {
  resourceType: string;
  label: string;
  /** Plural of `label` ("Health checks"). */
  labelPlural: string;
  pluginId: string;
  createCapable: boolean;
}

/** Title-case a resource segment for display ("system" -> "System"). */
function humanizeResource(resource: string): string {
  return resource
    .split(/[._-]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Collect the team-scopable resource kinds from a set of contracts. Pure +
 * exported for unit testing. Dedupes by `resourceType`, OR-ing `createCapable`
 * across procedures.
 */
export function collectResourceKinds(
  contracts: Iterable<unknown>,
): ResourceKind[] {
  const kinds = new Map<string, ResourceKind>();
  for (const contract of contracts) {
    for (const procedure of Object.values(
      contract as Record<string, unknown>,
    )) {
      const meta = (
        procedure as { ["~orpc"]?: { meta?: ProcedureMetadata } } | undefined
      )?.["~orpc"]?.meta;
      if (!meta?.instanceAccess) continue;
      // Only modes that key grants on the rule's OWN resource make it a
      // team-scopable kind. `parent`/`parentRecord` authorize through the
      // parent type's grants and `global` is the deliberate not-team-scoped
      // marker, so a procedure declaring only those never makes its rule
      // grantable (the health-check status rule is gated by a parent mode on
      // catalog.system and is no resource of its own).
      const mode = meta.instanceAccess.by;
      if (mode === "global" || mode === "parent" || mode === "parentRecord") {
        continue;
      }
      // A PARENT-gated create is authorized by MANAGE on the parent (e.g. a
      // system manager creating an incident/maintenance "for" their system), so
      // it needs no per-type create-capability grant - offering one in the Teams
      // "Resource creation" toggles would be redundant and misleading. Only a
      // PARENT-LESS create (a standalone object like a health-check
      // configuration) is genuinely create-capability-gated and belongs there.
      const createMode =
        meta.instanceAccess.by === "create" ? meta.instanceAccess : undefined;
      const createCapable = Boolean(createMode) && !createMode?.parent;
      for (const rule of meta.access ?? []) {
        const resourceType = `${rule.pluginId}.${rule.resource}`;
        const existing = kinds.get(resourceType);
        if (existing) {
          existing.createCapable = existing.createCapable || createCapable;
          if (rule.resourceLabel && existing.label === humanizeResource(rule.resource)) {
            existing.label = rule.resourceLabel;
            existing.labelPlural = rule.resourceLabelPlural ?? `${rule.resourceLabel}s`;
          }
        } else {
          kinds.set(resourceType, {
            resourceType,
            label: rule.resourceLabel ?? humanizeResource(rule.resource),
            labelPlural:
              rule.resourceLabelPlural ??
              `${rule.resourceLabel ?? humanizeResource(rule.resource)}s`,
            pluginId: rule.pluginId,
            createCapable,
          });
        }
      }
    }
  }
  return [...kinds.values()].toSorted((a, b) =>
    a.resourceType.localeCompare(b.resourceType),
  );
}

export interface DeregisterOptions {
  deleteSchema: boolean;
}

export class PluginManager {
  private registry = new ServiceRegistry();
  private pluginRpcRouters = new Map<string, unknown>();
  private pluginHttpHandlers = new Map<
    string,
    (req: Request) => Promise<Response>
  >();
  private extensionPointManager = createExtensionPointManager();

  // Access rule registry - stores all registered access rules with pluginId for hook emission
  private registeredAccessRules: (AccessRule & { pluginId: string })[] = [];
  private registeredCapabilities: CapabilityDefinition[] = [];
  // True once the boot-time `accessRulesRegistered` hooks were emitted.
  private accessRulesAnnounced = false;

  // Plugin metadata registry - stores PluginMetadata for request-time context injection
  private pluginMetadataRegistry = new Map<string, PluginMetadata>();
  // Package directory of each plugin, to find its migrations again later
  private pluginPaths = new Map<string, string>();

  // Cleanup handlers registered by plugins (LIFO execution)
  private cleanupHandlers = new Map<string, CleanupHandler[]>();

  // Shutdown hooks registered by plugins (run LIFO per plugin, plugins in
  // reverse dependency order, once, at process shutdown)
  private shutdownHooks = new Map<string, ShutdownHook[]>();

  // Topological init order (dependencies first); reversed for shutdown
  private pluginInitOrder: string[] = [];

  // Contract registry - stores plugin contracts for OpenAPI generation
  private pluginContractRegistry = new ObservableContractMap();

  // Hook subscriptions per plugin (for bulk unsubscribe)
  private hookSubscriptions = new Map<string, HookUnsubscribe[]>();

  // Started jobs and workers per plugin (metadata id), stopped on uninstall
  private pluginJobs = new Map<string, PluginJobs>();

  // Package name -> metadata plugin id of the backend packages THIS pod loaded.
  // The shared source of truth is `plugins.metadata_plugin_id`; this is the
  // fallback for the window before that column was written.
  private loadedMetadataIds = new Map<string, string>();

  // Global WebSocket route store for server-level routing
  private wsStore: WebSocketRouteStoreImpl;

  // Global readiness registry — plugins contribute probes, /ready aggregates them
  private readinessRegistry: CoreReadinessRegistry;

  // Audit/error event recorder — wired post-construction in index.ts.
  private eventRecorder: PluginEventRecorder | undefined;

  // Runtime plugins refused because `checkstack.engines` excludes this host
  // (package name -> why). Their backend never loads and the frontend list
  // omits them, so a plugin is never half-loaded.
  private incompatiblePlugins = new Map<string, string>();

  // Filesystem location plugins are installed into at runtime (set in
  // index.ts). The runtime install pipeline reads from here on bootstrap
  // and writes to here when handling broadcast install hooks.
  private runtimeDir: string | undefined;

  // In-process dedupe for bundle installs: the install broadcast fans out one
  // `pluginInstallationRequested` event PER package, so all siblings of a
  // bundle race to install the same set of tarballs into `runtimeDir`. Keyed
  // by bundleId, the first handler runs the single co-install and the rest
  // await the same promise (cross-pod isolation is inherent — each pod has its
  // own filesystem and its own map).
  private bundleInstallLocks = new Map<string, Promise<void>>();

  // Resolves once `/api/:pluginId/*` is registered on the root router and
  // Phase 2 (per-plugin init) is starting. The HTTP server awaits this
  // promise to know when it is safe to stop gating incoming requests.
  // Held as a deferred so the listener (server) can be wired up before
  // loadPlugins() runs.
  private resolveRoutesReady!: () => void;
  readonly routesReadyPromise: Promise<void>;
  /** The platform verification service including its sweep (core jobs). */
  readonly getVerificationService: () => Promise<VerificationServiceImpl>;

  constructor() {
    this.routesReadyPromise = new Promise<void>((resolve) => {
      this.resolveRoutesReady = resolve;
    });
    const registries = registerCoreServices({
      registry: this.registry,
      pluginRpcRouters: this.pluginRpcRouters,
      pluginHttpHandlers: this.pluginHttpHandlers,
      pluginContractRegistry: this.pluginContractRegistry,
      getPluginTitle: (pluginId) =>
        this.pluginMetadataRegistry.get(pluginId)?.title,
      registerContractAccessRules: (args) =>
        this.registerContractAccessRules(args),
      trackHookSubscription: ({ pluginId, unsubscribe }) =>
        this.trackHookSubscription(pluginId, unsubscribe),
    });
    this.getVerificationService = registries.getVerificationService;
    this.wsStore = registries.wsStore;
    this.readinessRegistry = registries.readinessRegistry;
    this.registry.register(coreServices.capabilities, {
      getAll: () => this.getAllCapabilities(),
    });
    this.registry.register(hostServices.pluginIntrospection, {
      getAllAccessRules: () => this.getAllAccessRules(),
      getAnonymousUsableAccessRuleIds: () =>
        this.getAnonymousUsableAccessRuleIds(),
      getResourceKinds: () => this.getResourceKinds(),
      getRenamedPlugins: () =>
        [...this.pluginMetadataRegistry.values()].flatMap(
          ({ pluginId, previousPluginIds }) =>
            previousPluginIds && previousPluginIds.length > 0
              ? [{ pluginId, previousPluginIds }]
              : [],
        ),
    });
  }

  /**
   * Register the plugin-owned access rules a just-registered contract uses.
   * Before the boot-time `accessRulesRegistered` hooks went out they are only
   * recorded (the loader emits them together); after that - a runtime-installed
   * plugin - they are announced immediately.
   */
  private registerContractAccessRules({
    pluginId,
    contract,
  }: {
    pluginId: string;
    contract: AnyContractRouter;
  }): void {
    const added = newOwnedContractRules({
      pluginId,
      contract,
      registered: this.registeredAccessRules,
    });
    if (added.length === 0) return;
    this.registeredAccessRules.push(...added);
    if (!this.accessRulesAnnounced) return;
    void this.registry
      .get(hostServices.eventBus, corePluginMetadata)
      .then((eventBus) =>
        eventBus.emit({
          hook: coreHooks.accessRulesRegistered,
          payload: {
            pluginId,
            accessRules: added,
          },
        }),
      )
      .catch((error: unknown) =>
        rootLogger.error(
          `Failed to announce contract access rules of ${pluginId}:`,
          error,
        ),
      );
  }

  /**
   * Register access rules owned by a core router (not a regular plugin).
   * Used by `pluginmanager` and other built-in admin endpoints whose access
   * rules need to be visible to the autoAuthMiddleware.
   */
  registerCoreAccessRules(
    pluginId: string,
    accessRules: AccessRule[],
  ): void {
    const prefixed = accessRules.map((rule) => ({
      ...rule,
      pluginId,
      id: `${pluginId}.${rule.id}`,
    }));
    this.registeredAccessRules.push(...prefixed);
  }

  /**
   * Register capabilities owned by a core router (not a regular plugin), e.g.
   * `pluginmanager` and `api-docs`, which have no backend plugin to call
   * `env.registerCapabilities`. Must run before `loadPlugins` so the auth
   * plugin's role and preset computation sees them.
   */
  registerCoreCapabilities(
    pluginId: string,
    capabilities: readonly CapabilityDefinition[],
  ): void {
    assertCapabilitiesOwnedBy({ pluginId, capabilities });
    this.registeredCapabilities.push(...capabilities);
  }

  /**
   * Register plugin metadata owned by a core router. The /api/:pluginId/*
   * dispatcher in api-router.ts looks up `pluginMetadataRegistry` to build
   * the RpcContext and 500s with "Plugin metadata not found in registry"
   * when the lookup misses. Regular plugins populate the registry as part
   * of their register() lifecycle; core routers (which never go through
   * that lifecycle) need to call this method to register theirs.
   */
  registerCorePluginMetadata(metadata: PluginMetadata): void {
    this.pluginMetadataRegistry.set(metadata.pluginId, metadata);
  }

  /**
   * Expose the underlying ServiceRegistry to internal core code. Plugins
   * should NEVER touch this directly — they go through the registered
   * service refs.
   */
  getRegistry(): ServiceRegistry {
    return this.registry;
  }

  /**
   * The plugin handler for a root `/.well-known/*` request (registered via
   * `RpcService.registerWellKnownHandler`), or undefined when none matches.
   */
  getWellKnownHandler(
    pathname: string,
  ): ((req: Request) => Promise<Response>) | undefined {
    return matchWellKnownHandler({
      handlers: this.pluginHttpHandlers,
      pathname,
    });
  }

  /** The largest request body `pathname` accepts (a plugin handler may opt into more than the default). */
  getRequestBodyLimit(pathname: string): number {
    return (
      topLevelBodyLimit({
        pathname,
        isPluginId: (id) => this.pluginMetadataRegistry.has(id),
      }) ?? bodyLimitFor({ handlers: this.pluginHttpHandlers, pathname })
    );
  }

  /** Whether the plugin package was skipped as incompatible with this host. */
  isIncompatiblePlugin({ name }: { name: string }): boolean {
    return this.incompatiblePlugins.has(name);
  }

  /**
   * Remember and report plugins skipped for host incompatibility. The reason
   * lands in the install events (the admin Events page) as a failed
   * `in-process-load`, once per distinct message so a restart loop does not
   * flood the log.
   */
  private async reportIncompatiblePlugins(
    plugins: IncompatiblePlugin[],
  ): Promise<void> {
    for (const plugin of plugins) {
      this.incompatiblePlugins.set(plugin.name, plugin.message);
      try {
        const [latest] =
          (await this.eventRecorder?.list({
            pluginName: plugin.name,
            limit: 1,
          })) ?? [];
        if (
          latest?.phase === "in-process-load" &&
          latest.status === "failed" &&
          latest.error === plugin.message
        ) {
          continue;
        }
        await this.eventRecorder?.record({
          pluginName: plugin.name,
          action: "install",
          phase: "in-process-load",
          status: "failed",
          error: plugin.message,
        });
      } catch (error) {
        rootLogger.warn(
          `Could not record the incompatibility of ${plugin.name}: ${extractErrorMessage(error)}`,
        );
      }
    }
  }

  setEventRecorder(recorder: PluginEventRecorder): void {
    this.eventRecorder = recorder;
  }

  getEventRecorder(): PluginEventRecorder | undefined {
    return this.eventRecorder;
  }

  setRuntimeDir(dir: string): void {
    this.runtimeDir = dir;
  }

  getRuntimeDir(): string | undefined {
    return this.runtimeDir;
  }

  /**
   * Get the global readiness registry so the server-level /ready endpoint
   * can aggregate plugin-contributed probes.
   */
  getReadinessRegistry(): CoreReadinessRegistry {
    return this.readinessRegistry;
  }

  /**
   * Get the global WebSocket route store for the backend server to use
   * during WebSocket upgrade routing.
   */
  getWsStore(): WebSocketRouteStoreImpl {
    return this.wsStore;
  }

  /** Every extension point and what each plugin registered on it. */
  listExtensionPoints(): ExtensionPointListing[] {
    return this.extensionPointManager.list();
  }

  /**
   * Offer a HOST-owned extension point (one the platform itself owns, e.g. the
   * public-host resolver registry). `create` builds the handle for one
   * contributing plugin.
   */
  registerExtensionPoint<T>({
    ref,
    create,
  }: {
    ref: ExtensionPoint<T>;
    create: ExtensionPointFactory<T>;
  }) {
    this.extensionPointManager.registerExtensionPoint({ ref, create, owner: "core" });
  }

  /** The handle of `ref` bound to `plugin` (what `env.getExtensionPoint` returns inside a plugin). */
  getExtensionPoint<T>({
    ref,
    plugin,
  }: {
    ref: ExtensionPoint<T>;
    plugin: PluginMetadata;
  }): T {
    return this.extensionPointManager.getExtensionPoint({ ref, plugin });
  }

  /**
   * Register a core router (not from a plugin, but from core backend).
   * Used for admin endpoints like plugin installation/deregistration.
   */
  registerCoreRouter(routerId: string, router: unknown): void {
    this.pluginRpcRouters.set(routerId, router);
  }

  getAllAccessRules(): AccessRule[] {
    // Return rules WITH their `pluginId` (it is a required AccessRule field now).
    // Their `id` is already fully-qualified (`{pluginId}.{id}`, see the registration
    // above), which is what gets synced to the DB and granted to roles.
    return [...this.registeredAccessRules];
  }

  /** Every capability registered by the loaded plugins, in registration order. */
  getAllCapabilities(): CapabilityDefinition[] {
    return [...this.registeredCapabilities];
  }

  /**
   * Get all registered contracts for OpenAPI generation.
   * Returns a map of pluginId -> contract.
   */
  getAllContracts(): Map<string, AnyContractRouter> {
    return new Map(this.pluginContractRegistry);
  }

  /**
   * Renamed plugins whose old and new data both exist, waiting for an
   * administrator (see `adopt-previous-plugin-data.ts`). Only plugins that run
   * here are listed: nothing can be decided for one that is not installed.
   */
  async listDataConflicts(): Promise<PluginDataConflict[]> {
    const conflicts = await listPluginDataConflicts({ pool: adminPool });
    return conflicts.filter(({ pluginId }) =>
      this.pluginMetadataRegistry.has(pluginId),
    );
  }

  /**
   * Carry out an administrator's choice. Returns `false` when it was already
   * decided. Every pod reads the plugin's data from the same schema name, so all
   * of them switch at once; the plugin's shared cache is emptied for the same
   * reason.
   */
  async resolveDataConflict({
    pluginId,
    previousPluginId,
    choice,
  }: {
    pluginId: string;
    previousPluginId: string;
    choice: "current" | "previous";
  }): Promise<boolean> {
    const pluginPath = this.pluginPaths.get(pluginId);
    const folder = pluginPath ? path.join(pluginPath, "drizzle") : undefined;
    const runtime =
      folder && fs.existsSync(folder)
        ? prepareRuntimeMigrationsFolder({ migrationsFolder: folder })
        : undefined;
    try {
      const resolved = await resolvePluginDataConflict({
        pool: adminPool,
        pluginId,
        previousPluginId,
        choice,
        migrationsFolder: runtime?.folder,
        logger: rootLogger,
      });
      if (resolved && choice === "previous") {
        const cacheManager = await this.registry.get(
          coreServices.cacheManager,
          corePluginMetadata,
        );
        await createScopedCache({
          pluginId,
          provider: cacheManager.getProvider(),
        }).deleteByPrefix({ prefix: "" });
      }
      return resolved;
    } finally {
      runtime?.cleanup();
    }
  }

  /** Display titles of the registered plugins (`pluginId -> title`), for the API reference. */
  getPluginTitles(): Map<string, string> {
    return new Map(
      [...this.pluginMetadataRegistry].map(([id, meta]) => [id, meta.title ?? id]),
    );
  }

  /**
   * Every registered contract VERSION (`pluginId`, `version`, `contract`),
   * ascending by version. OpenAPI emits one set of paths per entry.
   */
  getAllVersionedContracts(): VersionedContract[] {
    return this.pluginContractRegistry.getAllVersions();
  }

  /**
   * Qualified ids (`{pluginId}.{ruleId}`) of access rules an ANONYMOUS caller can
   * actually USE: a rule is included iff at least one registered procedure that
   * requires it has `userType: "public"` - the only userType where the anonymous
   * role's granted rules are consulted. Rules used solely by
   * authenticated/user/service procedures are excluded: granting them to the
   * anonymous role is inert (the auth middleware rejects unauthenticated callers
   * before access rules are checked), so the role editor uses this to avoid
   * misleading "granted but unusable" anonymous permissions.
   */
  getAnonymousUsableAccessRuleIds(): string[] {
    return collectAnonymousUsableRuleIds(
      this.pluginContractRegistry.values(),
    );
  }

  /**
   * Team-scopable resource kinds derived from the registered contracts. Used by
   * the teams admin UI to enumerate resource types and which ones support
   * team-based creation (create-capability grants).
   */
  getResourceKinds(): ResourceKind[] {
    return collectResourceKinds(this.pluginContractRegistry.values());
  }

  async loadPlugins(
    rootRouter: Hono,
    manualPlugins: BackendPlugin[] = [],
    options: {
      skipDiscovery?: boolean;
      manualPluginPaths?: Map<string, string>;
      /** Awaited between the last `init` and the first `afterPluginsReady`. */
      onPluginsInitialized?: () => Promise<void>;
    } = {}
  ) {
    await loadPluginsImpl({
      rootRouter,
      manualPlugins,
      manualPluginPaths: options.manualPluginPaths,
      skipDiscovery: options.skipDiscovery,
      deps: {
        onPluginsInitialized: options.onPluginsInitialized,
        registry: this.registry,
        pluginRpcRouters: this.pluginRpcRouters,
        pluginHttpHandlers: this.pluginHttpHandlers,
        extensionPointManager: this.extensionPointManager,
        registeredAccessRules: this.registeredAccessRules,
        getAllAccessRules: () => this.getAllAccessRules(),
        registeredCapabilities: this.registeredCapabilities,
        getAllCapabilities: () => this.getAllCapabilities(),
        getAnonymousUsableAccessRuleIds: () =>
          this.getAnonymousUsableAccessRuleIds(),
        getResourceKinds: () => this.getResourceKinds(),
        db,
        pluginMetadataRegistry: this.pluginMetadataRegistry,
        pluginPaths: this.pluginPaths,
        cleanupHandlers: this.cleanupHandlers,
        shutdownHooks: this.shutdownHooks,
        onInitOrder: (sortedIds) => {
          this.pluginInitOrder = sortedIds;
        },
        pluginContractRegistry: this.pluginContractRegistry,
        onApiRouteRegistered: () => this.resolveRoutesReady(),
        registerContractAccessRules: (args) =>
          this.registerContractAccessRules(args),
        onAccessRulesAnnounced: () => {
          this.accessRulesAnnounced = true;
        },
        hostVersion: RELEASE_VERSION,
        onIncompatiblePlugins: (plugins) =>
          this.reportIncompatiblePlugins(plugins),
        trackHookSubscription: ({ pluginId, unsubscribe }) =>
          this.trackHookSubscription(pluginId, unsubscribe),
        trackPluginJobs: ({ pluginId, jobs }) =>
          this.pluginJobs.set(pluginId, jobs),
        onBackendPluginsLoaded: (loaded) => this.recordBackendPlugins(loaded),
        registerReadinessCheck: ({ pluginId, check }) =>
          registerPluginReadinessCheck({
            registry: this.readinessRegistry,
            pluginId,
            check,
          }),
      },
    });
    // Defensive: if loadPlugins returned without ever calling the callback
    // (e.g. zero plugins discovered and no api route registered), unblock
    // the server gate anyway — by this point Hono is fully configured.
    this.resolveRoutesReady();
  }

  /**
   * Graceful-shutdown phase for plugins: runs every shutdown hook and cleanup
   * handler once, dependents first (reverse init order), each with its own
   * timeout. Errors are logged and never block other plugins.
   */
  async shutdownPlugins({
    defaultTimeoutMs,
    phaseDeadline,
    phase,
    clock = systemClock,
  }: {
    defaultTimeoutMs?: number;
    phaseDeadline?: number;
    /**
     * `"quiesce"` runs only the hooks that stop intake / end long-lived
     * streams (before the request drain); the default `"flush"` runs the rest
     * plus the cleanup handlers.
     */
    phase?: "quiesce" | "flush";
    clock?: ShutdownClock;
  } = {}): Promise<PluginShutdownResult> {
    return runPluginShutdown({
      initOrder: this.pluginInitOrder,
      hooks: this.shutdownHooks,
      cleanups: this.cleanupHandlers,
      defaultTimeoutMs,
      phaseDeadline,
      phase,
      clock,
      logger: {
        info: (message) => rootLogger.info(message),
        warn: (message, error) => rootLogger.warn(message, error),
        error: (message, error) => rootLogger.error(message, error),
      },
    });
  }

  /**
   * Record which metadata plugin id each loaded backend package registered
   * under: in this pod's memory and in the shared `plugins` row (so the
   * originator's destructive cleanup and every pod's teardown resolve the same
   * id). Idempotent, written only when the value changed.
   */
  async recordBackendPlugins(
    loaded: ReadonlyArray<{ packageName: string; metadataPluginId: string }>,
  ): Promise<void> {
    if (loaded.length === 0) return;
    const { plugins: pluginsTable } = await import("./schema");
    const { eq, and, or, isNull, ne } = await import("drizzle-orm");
    for (const { packageName, metadataPluginId } of loaded) {
      this.loadedMetadataIds.set(packageName, metadataPluginId);
      await db
        .update(pluginsTable)
        .set({ metadataPluginId })
        .where(
          and(
            eq(pluginsTable.name, packageName),
            or(
              isNull(pluginsTable.metadataPluginId),
              ne(pluginsTable.metadataPluginId, metadataPluginId),
            ),
          ),
        );
    }
  }

  /**
   * In-process teardown of a plugin. Runs on EVERY instance that receives
   * the deregistration broadcast (the originator AND all replicas).
   *
   * `packageName` is the npm package of the `plugins` row. Everything the
   * plugin registered in-process is keyed by its METADATA plugin id, so the
   * id is resolved first (shared row, then this pod's own record) and the
   * teardown runs against it. A package without a backend part (`common`,
   * `frontend`) registered nothing and has no id.
   *
   * Strictly memory-only: clears registries, runs cleanup handlers, removes
   * collectors and access rules. **Does NOT touch shared persistent state**
   * (Postgres schemas, plugin_configs, plugin_artifacts, plugins rows) —
   * destructive cleanup is the originator's job, see `deletePluginData`.
   */
  async deregisterPluginInProcess(packageName: string): Promise<void> {
    rootLogger.info(`🔄 Deregistering plugin in-process: ${packageName}...`);

    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    // Decide from the SHARED `plugins` row (still present: `deletePluginData`
    // runs after this broadcast settles), read BEFORE teardown, so the
    // browser signal never depends on this pod's local state or a name suffix.
    const { plugins: pluginsTable } = await import("./schema");
    const { eq } = await import("drizzle-orm");
    const [row] = await db
      .select({
        type: pluginsTable.type,
        isUninstallable: pluginsTable.isUninstallable,
        metadataPluginId: pluginsTable.metadataPluginId,
      })
      .from(pluginsTable)
      .where(eq(pluginsTable.name, packageName))
      .limit(1);
    const frontendRemote = row ? hasFrontendRemote({ row }) : false;
    const metadataPluginId = resolveMetadataPluginId({
      recordedId: row?.metadataPluginId,
      loadedId: this.loadedMetadataIds.get(packageName),
    });

    await eventBus.emitLocal({
      hook: coreHooks.pluginDeregistering,
      payload: {
        packageName,
        metadataPluginId,
        reason: "uninstall" as const,
      },
    });

    if (metadataPluginId) {
      this.registry.allowHostServices({ pluginId: metadataPluginId });
      await teardownPluginInProcess({
        pluginId: metadataPluginId,
        state: {
          cleanupHandlers: this.cleanupHandlers,
          shutdownHooks: this.shutdownHooks,
          hookSubscriptions: this.hookSubscriptions,
          pluginHttpHandlers: this.pluginHttpHandlers,
          pluginMetadataRegistry: this.pluginMetadataRegistry,
          pluginPaths: this.pluginPaths,
          pluginJobs: this.pluginJobs,
          removeRouters: ({ pluginId }) =>
            deregisterVersionedRouters({
              routers: this.pluginRpcRouters,
              contracts: this.pluginContractRegistry,
              pluginId,
            }),
          removeAccessRules: ({ pluginId }) => {
            this.registeredAccessRules = this.registeredAccessRules.filter(
              (rule) => rule.pluginId !== pluginId,
            );
            this.registeredCapabilities = this.registeredCapabilities.filter(
              (capability) => capability.pluginId !== pluginId,
            );
          },
          removeExtensionPoints: ({ pluginId }) => {
            this.extensionPointManager.removePlugin({ pluginId });
            // Every owner-tracking registry (createOwnedRegistry) drops what
            // the plugin contributed, so an uninstall leaves no ghost entries.
            for (const { registry, ids } of unregisterAllRegistriesByOwner({
              pluginId,
            })) {
              rootLogger.debug(
                `   -> Unregistered ${ids.length} ${registry} contribution(s) of ${pluginId}`,
              );
            }
          },
          logger: {
            error: (message, error) => rootLogger.error(message, error),
          },
        },
      });
    } else {
      rootLogger.debug(
        `Package ${packageName} registered no backend plugin in-process; nothing to tear down.`,
      );
    }
    this.loadedMetadataIds.delete(packageName);

    // The package's files are this pod's own disk copy: remove them, so a later
    // install never finds (and loads) a stale copy of this version.
    if (row?.isUninstallable && this.runtimeDir) {
      try {
        removeRuntimePackage({ runtimeDir: this.runtimeDir, packageName });
      } catch (error) {
        rootLogger.warn(
          `Could not remove the files of ${packageName}: ${extractErrorMessage(error)}`,
        );
      }
    }

    await eventBus.emit({
      hook: coreHooks.pluginDeregistered,
      payload: {
        packageName,
        metadataPluginId,
        hasFrontendRemote: frontendRemote,
      },
    });
    rootLogger.info(`✅ Plugin deregistered in-process: ${packageName}`);
  }

  /**
   * Originator-only destructive cleanup.
   *
   * Runs AFTER `deregisterPluginInProcess` has been broadcast and acked
   * across all instances. Drops the plugin's Postgres schema, deletes its
   * plugin_configs rows, deletes the artifact, deletes the `plugins` row.
   *
   * The schema and the `plugin_configs` rows are keyed by the METADATA plugin
   * id (`plugin_<id>`), the artifacts and rows by PACKAGE name; the ids are read
   * from the `plugins` rows before they are deleted. A bundle's `common` and
   * `frontend` packages have no id and no schema.
   *
   * Multiple instances must NOT call this concurrently — coordination via
   * the originator's request handler is the contract.
   */
  async deletePluginData({
    packageNames,
    bundleId,
    deleteSchema,
    deleteConfigs,
  }: {
    packageNames: string[];
    bundleId?: string | null;
    deleteSchema: boolean;
    deleteConfigs: boolean;
  }): Promise<void> {
    rootLogger.info(
      `🗑 Originator: cleaning up data for ${packageNames.join(", ")}...`,
    );

    const { plugins, pluginConfigs } = await import("./schema");
    const { inArray, eq, and, sql } = await import("drizzle-orm");

    const packageRows = await db
      .select({
        name: plugins.name,
        type: plugins.type,
        metadataPluginId: plugins.metadataPluginId,
      })
      .from(plugins)
      .where(inArray(plugins.name, packageNames));
    const { pluginIds, unresolved } = metadataPluginIdsForPackages({
      rows: packageRows.map((row) => ({
        ...row,
        metadataPluginId:
          resolveMetadataPluginId({
            recordedId: row.metadataPluginId,
            loadedId: this.loadedMetadataIds.get(row.name),
          }) ?? null,
      })),
    });
    if (unresolved.length > 0) {
      rootLogger.warn(
        `No plugin id was recorded for ${unresolved.join(", ")} (the package never loaded), so its database schema and settings cannot be located and are kept.`,
      );
    }

    if (deleteSchema) {
      for (const pluginId of pluginIds) {
        try {
          // `getPluginSchemaName` asserts the pluginId charset, and
          // `sql.identifier` emits a properly quoted+escaped identifier, so a
          // hostile pluginId cannot break out of the DROP SCHEMA statement.
          const schemaName = getPluginSchemaName(pluginId);
          await db.execute(
            sql`DROP SCHEMA IF EXISTS ${sql.identifier(schemaName)} CASCADE`,
          );
          rootLogger.info(`   -> Dropped schema: ${schemaName}`);
        } catch (error) {
          rootLogger.error(`Failed to drop schema for ${pluginId}:`, error);
        }
      }
    }

    if (deleteConfigs && pluginIds.length > 0) {
      await db
        .delete(pluginConfigs)
        .where(inArray(pluginConfigs.pluginId, pluginIds));
      rootLogger.debug(`   -> Deleted plugin_configs rows`);
    }

    const artifactStore = await this.registry.get(
      hostServices.pluginArtifactStore,
      corePluginMetadata,
    );
    if (bundleId) {
      await artifactStore.deleteByBundle({ bundleId });
    } else {
      for (const pluginName of packageNames) {
        await artifactStore.delete({ pluginName });
      }
    }
    rootLogger.debug(`   -> Deleted plugin_artifacts rows`);

    await (bundleId
      ? db.delete(plugins).where(eq(plugins.bundleId, bundleId))
      : db
          .delete(plugins)
          .where(
            and(
              inArray(plugins.name, packageNames),
              eq(plugins.isUninstallable, true),
            ),
          ));
    rootLogger.info(`✅ Originator: data cleanup complete`);
  }

  /**
   * Track a hook subscription for a plugin (for bulk unsubscribe during deregistration)
   */
  trackHookSubscription(pluginId: string, unsubscribe: HookUnsubscribe): void {
    const existing = this.hookSubscriptions.get(pluginId) || [];
    existing.push(unsubscribe);
    this.hookSubscriptions.set(pluginId, existing);
  }

  /**
   * Originator-side: broadcast in-process deregistration to all instances.
   * Carries plugin ids only — no destructive flags. Destructive ops happen
   * locally on the originator after the broadcast settles
   * (see `deletePluginData`).
   */
  async broadcastDeregistration(packageNames: string[]): Promise<void> {
    rootLogger.info(`📢 Broadcasting deregistration: ${packageNames.join(", ")}`);
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    for (const packageName of packageNames) {
      await eventBus.emit({
        hook: coreHooks.pluginDeregistrationRequested,
        payload: {
          packageName,
          deleteSchema: false, // unused by listeners now — destructive ops are originator-only
        },
      });
    }
  }

  /**
   * Originator-side: broadcast in-process installation to all instances.
   * Each receiver pulls the artifact from `plugin_artifacts` and loads.
   */
  async broadcastInstallation(pluginIds: string[]): Promise<void> {
    rootLogger.info(`📢 Broadcasting installation: ${pluginIds.join(", ")}`);
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    for (const pluginId of pluginIds) {
      await eventBus.emit({
        hook: coreHooks.pluginInstallationRequested,
        payload: {
          packageName: pluginId,
          pluginPath: "", // ignored — receivers resolve via plugin_artifacts
        },
      });
    }
  }

  /**
   * Setup lifecycle listeners for multi-instance coordination.
   * Must be called after EventBus is available (after loadPlugins).
   */
  async setupLifecycleListeners(): Promise<void> {
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);

    // Listen for deregistration broadcasts (from any instance) — every
    // instance does in-process teardown only. Originator separately runs
    // `deletePluginData` after the broadcast settles.
    await eventBus.subscribe({
      pluginId: "core",
      hook: coreHooks.pluginDeregistrationRequested,
      listener: async ({ packageName }) => {
        rootLogger.info(
          `📥 Received deregistration request for: ${packageName}`,
        );
        try {
          await this.deregisterPluginInProcess(packageName);
          await this.eventRecorder?.record({
            pluginName: packageName,
            action: "uninstall",
            phase: "in-process-unload",
            status: "succeeded",
          });
        } catch (error) {
          await this.eventRecorder?.record({
            pluginName: packageName,
            action: "uninstall",
            phase: "in-process-unload",
            status: "failed",
            error: extractErrorMessage(error),
          });
          throw error;
        }
      },
      options: { mode: "broadcast" },
    });

    // Listen for installation broadcasts (from any instance) — every
    // instance hydrates the artifact (if not already on disk) then loads.
    await eventBus.subscribe({
      pluginId: "core",
      hook: coreHooks.pluginInstallationRequested,
      listener: async ({ packageName: pluginId }) => {
        rootLogger.info(`📥 Received installation request for: ${pluginId}`);
        try {
          await this.hydrateAndLoadPlugin(pluginId);
          await this.eventRecorder?.record({
            pluginName: pluginId,
            action: "install",
            phase: "in-process-load",
            status: "succeeded",
          });
        } catch (error) {
          await this.eventRecorder?.record({
            pluginName: pluginId,
            action: "install",
            phase: "in-process-load",
            status: "failed",
            error: extractErrorMessage(error),
          });
          throw error;
        }
      },
      options: { mode: "broadcast" },
    });

    rootLogger.debug("🔗 Lifecycle listeners registered");
  }

  async getService<T>(ref: ServiceRef<T>): Promise<T | undefined> {
    try {
      return await this.registry.get(ref, corePluginMetadata);
    } catch {
      return undefined;
    }
  }

  registerService<T>({ ref, impl }: { ref: ServiceRef<T>; impl: T }) {
    this.registry.register(ref, impl);
  }

  /**
   * Resolve a plugin's `plugins` row, fetch its artifact from the artifact
   * store (or original `PluginSource` as a fallback), install it into the
   * runtime dir if not present, and run `loadSinglePlugin`. Used by both
   * the installation broadcast handler AND the fresh-instance bootstrap
   * step in `loadPlugins`.
   */
  async hydrateAndLoadPlugin(pluginId: string): Promise<void> {
    const { plugins: pluginsTable } = await import("./schema");
    const { eq } = await import("drizzle-orm");

    const rows = await db
      .select()
      .from(pluginsTable)
      .where(eq(pluginsTable.name, pluginId))
      .limit(1);

    if (rows.length === 0) {
      throw new Error(`Plugin '${pluginId}' has no row in 'plugins' table`);
    }
    const row = rows[0];

    // Host compatibility BEFORE the package is installed, imported or its
    // migrations run (`loadSinglePlugin` migrates). The originator checked at
    // install; a replica on another release (rolling upgrade) checks again.
    if (row.isUninstallable) {
      const siblings = row.bundleId
        ? await db
            .select()
            .from(pluginsTable)
            .where(eq(pluginsTable.bundleId, row.bundleId))
        : [row];
      const incompatible = findIncompatiblePlugins({
        rows: siblings,
        hostVersion: RELEASE_VERSION,
      }).find((plugin) => plugin.name === pluginId);
      if (incompatible) {
        await this.reportIncompatiblePlugins([incompatible]);
        throw new Error(incompatible.message);
      }
    }

    // Fast path: monorepo-local plugin, just load by package name / path.
    if (!row.isUninstallable) {
      if (hasBackendPart({ type: row.type })) {
        await this.loadSinglePlugin(pluginId, row.path, row.type);
        await this.emitPluginInstalled({ row });
      }
      return;
    }

    if (!this.runtimeDir) {
      throw new Error(
        `Runtime plugin dir not configured — call setRuntimeDir before hydrating runtime plugins.`,
      );
    }

    const pkgDir = runtimePackageDir({
      runtimeDir: this.runtimeDir,
      packageName: pluginId,
    });
    if (needsRuntimeInstall({ pkgDir, version: row.version })) {
      // Not on this pod's disk at the row's version (missing, or stale files
      // of another version) — pull from the artifact store and install.
      if (row.bundleId) {
        // Multi-package bundle: install ALL siblings in one `bun install` so a
        // sibling that depends on another sibling resolves from the bundled
        // tarballs instead of 404ing against a registry (the siblings are
        // shipped inside the bundle and are usually unpublished). Deduped per
        // bundleId so the parallel per-package broadcast handlers cooperate.
        await this.ensureBundleInstalled(row.bundleId);
      } else {
        const artifactStore = await this.registry.get(
          hostServices.pluginArtifactStore,
          corePluginMetadata,
        );
        const artifact = await artifactStore.fetch({
          pluginName: pluginId,
          version: row.version,
        });
        if (!artifact) {
          throw new Error(
            `No tarball found in plugin_artifacts for ${pluginId}@${row.version}. ` +
              `The plugin row exists but its artifact is missing — re-install from the original source.`,
          );
        }
        // Fail-closed integrity re-verification: re-hash the artifact bytes and
        // compare against the digest pinned at install time. A mismatch throws
        // (refuses to load this plugin); a missing digest is backfilled.
        await verifyAndBackfillArtifactDigest({
          db,
          pluginName: pluginId,
          tarball: artifact.tarball,
          recordedDigest: row.installedDigest,
        });
        const allowInstallScripts =
          (row.metadata as { checkstack?: { allowInstallScripts?: boolean } })
            ?.checkstack?.allowInstallScripts === true;

        const installerRegistry = await this.registry.get(
          hostServices.pluginInstallerRegistry,
          corePluginMetadata,
        );
        // Any installer's installFromArtifact does the same thing (delegates
        // to the shared install-from-tarball helper) — pick npm.
        await installerRegistry
          .forSource("npm")
          .installFromArtifact({
            tarball: artifact.tarball,
            pluginName: pluginId,
            allowInstallScripts,
          });
      }
    }

    // Only BACKEND packages register as backend plugins. A bundle's `common`
    // (a plain library) and `frontend` (served to the browser via
    // /api/plugins) siblings still need to be installed on disk — done above —
    // but they export no `BackendPlugin`, so loading them here would throw.
    // This mirrors the fresh-instance bootstrap, which installs every package
    // but only imports `type = 'backend'` rows.
    if (hasBackendPart({ type: row.type })) {
      await this.loadSinglePlugin(pluginId, pkgDir, row.type, {
        runtimeInstalled: true,
      });
    }
    // The package is on disk (the frontend remote is now servable by this
    // pod) and any backend part is loaded: tell browsers. Frontend-only
    // siblings of a bundle signal here too, since they never load as backend.
    if (hasBackendPart({ type: row.type }) || hasFrontendRemote({ row })) {
      await this.emitPluginInstalled({ row });
    }
  }

  /** Emit `pluginInstalled`, flagging whether the package is a frontend remote. */
  private async emitPluginInstalled({
    row,
  }: {
    row: {
      name: string;
      type: string;
      version: string;
      isUninstallable: boolean;
    };
  }): Promise<void> {
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    await eventBus.emit({
      hook: coreHooks.pluginInstalled,
      payload: {
        packageName: row.name,
        version: row.version,
        hasFrontendRemote: hasFrontendRemote({ row }),
      },
    });
  }

  /**
   * Install every package of a bundle into `runtimeDir` in a single
   * `bun install`, deduped per bundleId so the N parallel per-package install
   * broadcasts run it exactly once. Resolves when the bundle is on disk.
   */
  private async ensureBundleInstalled(bundleId: string): Promise<void> {
    const inflight = this.bundleInstallLocks.get(bundleId);
    if (inflight) return inflight;
    const promise = this.installBundleNow(bundleId).finally(() => {
      this.bundleInstallLocks.delete(bundleId);
    });
    this.bundleInstallLocks.set(bundleId, promise);
    return promise;
  }

  private async installBundleNow(bundleId: string): Promise<void> {
    if (!this.runtimeDir) {
      throw new Error(
        `Runtime plugin dir not configured — call setRuntimeDir before hydrating runtime plugins.`,
      );
    }
    const { plugins: pluginsTable } = await import("./schema");
    const { eq } = await import("drizzle-orm");

    const siblings = await db
      .select()
      .from(pluginsTable)
      .where(eq(pluginsTable.bundleId, bundleId));
    if (siblings.length === 0) {
      throw new Error(`Bundle '${bundleId}' has no rows in 'plugins' table`);
    }

    const artifactStore = await this.registry.get(
      hostServices.pluginArtifactStore,
      corePluginMetadata,
    );
    const packages: Array<{ tarball: Uint8Array; pluginName: string }> = [];
    for (const sib of siblings) {
      const artifact = await artifactStore.fetch({
        pluginName: sib.name,
        version: sib.version,
      });
      if (!artifact) {
        throw new Error(
          `No tarball found in plugin_artifacts for ${sib.name}@${sib.version} ` +
            `(bundle ${bundleId}). Re-install from the original source.`,
        );
      }
      // Fail-closed integrity re-verification per sibling before the bundle is
      // installed; a tampered sibling aborts the whole bundle install.
      await verifyAndBackfillArtifactDigest({
        db,
        pluginName: sib.name,
        tarball: artifact.tarball,
        recordedDigest: sib.installedDigest,
      });
      packages.push({ tarball: artifact.tarball, pluginName: sib.name });
    }

    // `--ignore-scripts` is all-or-nothing for one command; gate on the
    // primary package the operator chose to trust.
    const primary = siblings.find((s) => s.isPrimary) ?? siblings[0];
    const allowInstallScripts =
      (primary.metadata as { checkstack?: { allowInstallScripts?: boolean } })
        ?.checkstack?.allowInstallScripts === true;

    await installBundleFromArtifacts({
      packages,
      allowInstallScripts,
      runtimeDir: this.runtimeDir,
    });
  }

  /**
   * Register + initialize an installed plugin module.
   *
   * Pre-condition: the package must already be importable (either monorepo
   * source via the workspace, or installed under `runtime_plugins/node_modules`
   * by `hydrateAndLoadPlugin`).
   */
  async loadSinglePlugin(
    pluginId: string,
    pluginPath: string,
    packageType: string = "backend",
    { runtimeInstalled = false }: { runtimeInstalled?: boolean } = {},
  ): Promise<void> {
    rootLogger.info(`🔌 Loading plugin at runtime: ${pluginId}`);

    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    await eventBus.emitLocal({
      hook: coreHooks.pluginInstalling,
      payload: {
        packageName: pluginId,
      },
    });

    try {
      let pluginModule;

      try {
        pluginModule = await importBackendModule({
          name: pluginId,
          path: pluginPath,
          type: packageType,
          runtimeInstalled,
        });
      } catch (error) {
        throw new Error(
          `Plugin ${pluginId} module not available locally — call hydrateAndLoadPlugin instead, or check that the plugin is correctly installed.`,
          { cause: error },
        );
      }

      const backendPlugin: BackendPlugin = pluginModule.default;

      if (!backendPlugin || typeof backendPlugin.register !== "function") {
        throw new Error(
          `Plugin ${pluginId} does not export a valid BackendPlugin`
        );
      }

      const metaPluginId = backendPlugin.metadata.pluginId;
      // A runtime-installed plugin never resolves a host service.
      if (runtimeInstalled) {
        this.registry.denyHostServices({ pluginId: metaPluginId });
      }
      // Uninstall tears down and deletes by this id, not the package name.
      await this.recordBackendPlugins([
        { packageName: pluginId, metadataPluginId: metaPluginId },
      ]);

      // Store metadata for request-time context injection
      this.pluginMetadataRegistry.set(metaPluginId, backendPlugin.metadata);
      this.pluginPaths.set(metaPluginId, pluginPath);

      // 2. Register plugin (Phase 1)
      const pendingInits: {
        pluginId: string;
        init: () => Promise<void>;
        afterPluginsReady?: () => Promise<void>;
      }[] = [];

      const registerAccessRulesFor = (accessRules: AccessRule[]) => {
        const known = new Set(this.registeredAccessRules.map((r) => r.id));
        const prefixed = accessRules
          .map((p) => ({
            ...p,
            id: `${metaPluginId}.${p.id}`,
            pluginId: metaPluginId,
          }))
          .filter((rule) => !known.has(rule.id));
        this.registeredAccessRules.push(...prefixed);

        // Emit access rule hook
        eventBus.emit({
          hook: coreHooks.accessRulesRegistered,
          payload: {
            pluginId: metaPluginId,
            accessRules: prefixed,
          },
        });
      };
      const resources = createResourceRegistrar({
        metadata: backendPlugin.metadata,
        registerAccessRules: registerAccessRulesFor,
        registerCapabilities: (capabilities) => {
          assertCapabilitiesOwnedBy({
            pluginId: metaPluginId,
            capabilities,
          });
          this.registeredCapabilities.push(...capabilities);
        },
        // The PLATFORM publishes the plugin's resources (owner passed per
        // entry), so it reads its own host service as core: a runtime-installed
        // plugin is denied host services, and resolving as that plugin made
        // every runtime install fail to load.
        getResolverRegistry: () =>
          this.registry.get(hostServices.resourceResolverRegistry, corePluginMetadata),
      });

      const queueManager = await this.registry.get(
        coreServices.queueManager,
        corePluginMetadata,
      );
      const jobs = createPluginJobs({
        pluginId: metaPluginId,
        queueManager,
        getLogger: () =>
          this.registry.get(coreServices.logger, { pluginId: metaPluginId }),
      });
      this.pluginJobs.set(metaPluginId, jobs);
      const userDeletedHandlers: UserDeletedHandler[] = [];
      const pendingSubscriptions: Promise<unknown>[] = [];

      let registering = true;
      await backendPlugin.register({
        registerJob: jobs.registerJob,
        registerWorker: jobs.registerWorker,
        onUserDeleted: ({ handler, workerGroup }) => {
          userDeletedHandlers.push({
            handler,
            workerGroup: workerGroup ?? "user-cleanup",
          });
        },
        registerInit: (args) => {
          // A required client of a plugin that is not installed fails the load.
          collectClientEdges({
            plugins: [{ pluginId: metaPluginId, clients: args.clients }],
            knownPluginIds: this.pluginMetadataRegistry.keys(),
          });
          // Shared by init and afterPluginsReady, as in the boot loader.
          const resolvedDeps: Record<string, unknown> = {};
          const erased = eraseInit({
            init: args.init,
            afterPluginsReady: args.afterPluginsReady,
          });
          let initResult: unknown;
          pendingInits.push({
            pluginId: metaPluginId,
            init: async () => {
              // Resolve dependencies
              for (const [key, ref] of Object.entries(args.deps)) {
                resolvedDeps[key] = await this.registry.get(
                  ref as ServiceRef<unknown>,
                  backendPlugin.metadata
                );
              }
              resolvedDeps["clients"] = resolveClients({
                clients: args.clients,
                installedPluginIds: new Set(this.pluginMetadataRegistry.keys()),
                rpcClient: await this.registry.get(
                  coreServices.rpcClient,
                  backendPlugin.metadata,
                ),
              });
              // Inject the plugin-scoped database when a schema is declared —
              // mirrors the full-system loader (plugin-loader Phase 2). Without
              // this the `database` init arg is undefined and the plugin's
              // service throws on its first query.
              if (args.schema) {
                resolvedDeps["database"] = createScopedDb(
                  db,
                  getPluginSchemaName(metaPluginId),
                );
              }
              await resources.wrapInit(async () => {
                initResult = await erased.init(resolvedDeps);
              })();
            },
            // A runtime install gets the same afterPluginsReady phase as a
            // boot: every other plugin is already ready, so it runs right
            // after this plugin's init, with the boot loader's context.
            afterPluginsReady: erased.afterPluginsReady
              ? async () => {
                  const eventBus = await this.registry.get(
                    hostServices.eventBus,
                    corePluginMetadata,
                  );
                  await erased.afterPluginsReady?.(
                    buildAfterPluginsReadyContext({
                      resolvedDeps,
                      initResult,
                      eventBus,
                      pluginId: metaPluginId,
                      track: (unsubscribe) =>
                        this.trackHookSubscription(metaPluginId, unsubscribe),
                      onSubscribeError: (error) =>
                        rootLogger.error(
                          `Hook subscription failed for ${metaPluginId}:`,
                          error,
                        ),
                      pending: pendingSubscriptions,
                    }),
                  );
                }
              : undefined,
          });
        },
        registerAccessRules: registerAccessRulesFor,
        registerSettings: ({ definition, ...options }) =>
          registerPluginSettings({
            pluginId: metaPluginId,
            registry: this.registry,
            definition,
            options,
          }),
        registerResource: ({ resource, ...options }) =>
          resources.registerResource(resource, options),
        registerCapabilities: (capabilities) => {
          assertCapabilitiesOwnedBy({
            pluginId: metaPluginId,
            capabilities,
          });
          resources.noteDeclaredCapabilities(capabilities);
          this.registeredCapabilities.push(...capabilities);
        },
        registerService: ({ ref, impl }) => {
          this.registry.register(ref, impl);
        },
        registerServiceFactory: ({ ref, factory }) => {
          this.registry.registerFactory(ref, (consumer) => factory({ consumer }));
        },
        // Registry-backed resolver for arbitrary cross-plugin refs, using
        // this plugin's identity as the consumer. Mirrors the plugin-loader
        // `env.getService`; resolves through the real ServiceRegistry and
        // throws clearly on a missing ref (never silently undefined).
        getService: <T>(ref: ServiceRef<T>) =>
          this.registry.get(ref, backendPlugin.metadata),
        registerExtensionPoint: ({ ref, create }) => {
          this.extensionPointManager.registerExtensionPoint({ ref, create, owner: metaPluginId });
        },
        registerCleanup: (cleanup) => {
          const handlers = this.cleanupHandlers.get(metaPluginId) || [];
          handlers.push(cleanup);
          this.cleanupHandlers.set(metaPluginId, handlers);
        },
        registerReadinessCheck: (check) =>
          registerPluginReadinessCheck({
            registry: this.readinessRegistry,
            pluginId: metaPluginId,
            check,
          }),
        registerShutdownHook: (hook) => {
          const hooks = this.shutdownHooks.get(metaPluginId) || [];
          hooks.push(hook);
          this.shutdownHooks.set(metaPluginId, hooks);
        },
        getExtensionPoint: <T>(ref: ExtensionPoint<T>) => {
          if (registering) {
            throw new Error(
              `Plugin ${metaPluginId} called env.getExtensionPoint('${ref.id}') from register(); contribute from init.`,
            );
          }
          return this.extensionPointManager.getExtensionPoint({
            ref,
            plugin: backendPlugin.metadata,
          });
        },
        registerRouter: ({
          router,
          contract,
          version,
        }: {
          router: unknown;
          contract: AnyContractRouter;
          version?: number;
        }) => {
          registerVersionedRouter({
            routers: this.pluginRpcRouters,
            contracts: this.pluginContractRegistry,
            metadata: backendPlugin.metadata,
            router,
            contract,
            version,
          });
          this.registerContractAccessRules({
            pluginId: metaPluginId,
            contract,
          });
        },
      });
      registering = false;
      resources.finalize();

      // 2.5. Run this plugin's Drizzle migrations into its isolated schema
      // before init, so its tables exist when the service issues its first
      // query. Mirrors the full-system loader; a runtime-installed plugin
      // ships its `drizzle/` folder inside the package.
      const migrationsFolder = path.join(pluginPath, "drizzle");
      // A renamed plugin takes its old schema and settings over first.
      await adoptPreviousPluginData({
        pool: adminPool,
        metadata: backendPlugin.metadata,
        installedPluginIds: new Set(this.pluginMetadataRegistry.keys()),
        logger: rootLogger,
      });
      if (fs.existsSync(migrationsFolder)) {
        const runtime = prepareRuntimeMigrationsFolder({ migrationsFolder });
        try {
          await runPluginMigrations({
            pool: adminPool,
            migrationsFolder: runtime.folder,
            migrationsSchema: getPluginSchemaName(metaPluginId),
          });
        } finally {
          runtime.cleanup();
        }
      }

      // 3. Initialize plugin (Phase 2)
      for (const pending of pendingInits) {
        await pending.init();
      }
      // Start the jobs and workers it registered and its user-deleted cleanups.
      await jobs.activate();
      const subscribeUserDeleted = createUserDeletedSubscriber({
        pluginId: metaPluginId,
        pending: pendingSubscriptions,
        handlers: userDeletedHandlers,
        eventBus,
        db,
        track: (unsubscribe) =>
          this.trackHookSubscription(metaPluginId, unsubscribe),
      });
      subscribeUserDeleted();

      // 3b. afterPluginsReady (Phase 3), then start what it registered.
      for (const pending of pendingInits) {
        await pending.afterPluginsReady?.();
      }
      subscribeUserDeleted();
      await settleSubscriptions({ pending: pendingSubscriptions });
      await jobs.activate();

      // 4. Emit pluginInitialized
      await eventBus.emit({
        hook: coreHooks.pluginInitialized,
        payload: {
          pluginId: metaPluginId,
        },
      });

      // `pluginInstalled` is emitted by `hydrateAndLoadPlugin`, which knows
      // the shared `plugins` row (and so whether a frontend remote exists).

      rootLogger.info(`✅ Plugin loaded at runtime: ${pluginId}`);
    } catch (error) {
      rootLogger.error(`❌ Failed to load plugin ${pluginId}:`, error);
      throw error;
    }
  }
}
