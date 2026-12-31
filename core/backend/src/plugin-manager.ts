import { createScopedCache } from "@checkstack/cache-api";
import type { Hono } from "hono";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import {
  coreHooks,
  coreServices,
  type BackendPlugin,
  type CleanupHandler,
  type ExtensionPoint,
  type ExtensionPointFactory,
  type HookUnsubscribe,
  type ServiceRef,
  type ShutdownHook,
} from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { type ExtensionPointListing } from "@checkstack/backend-api/host";
import { assertCapabilitiesOwnedBy, hostServices } from "@checkstack/backend-api/host";
import {
  extractErrorMessage,
  type AccessRule,
  type CapabilityDefinition,
  type PluginMetadata,
  type ProcedureMetadata,
} from "@checkstack/common";
import { corePluginMetadata } from "@checkstack/common/host";
import type { AnyContractRouter } from "@orpc/contract";
import { adminPool, db } from "./db";
import { RELEASE_VERSION } from "./generated/release-version";
import { rootLogger } from "./logger";
import { PluginInstallError } from "./services/plugin-installers/plugin-install-error";
import { newOwnedContractRules } from "./plugin-manager/contract-access-rules";
import { registerCoreServices } from "./plugin-manager/core-services";
import { createExtensionPointManager } from "./plugin-manager/extension-points";
import type { SkippedPlugin } from "./plugin-manager/host-compatibility";
import { hasPluginThatNeedsUpdate } from "./plugin-manager/upgrade-notice";
import { bodyLimitFor } from "./plugin-manager/http-body-limits";
import { PluginHttpHandlers } from "./plugin-manager/plugin-http-handlers";
import { isBuiltinPluginId } from "./plugin-manager/plugin-identity";
import type { PluginJobs } from "./plugin-manager/plugin-jobs";
import { migrationsFolderOf } from "./plugin-manager/plugin-phases";
import {
  loadPlugins as loadPluginsImpl,
  type LoadedPackage,
} from "./plugin-manager/plugin-loader";
import { teardownPluginInProcess } from "./plugin-manager/plugin-teardown";
import type { PluginHostState } from "./plugin-manager/register-plugin";
import {
  RuntimePlugins,
  type RunningPlugin,
  type RuntimePluginRow,
} from "./plugin-manager/runtime-plugins";
import type { PendingInit } from "./plugin-manager/types";
import {
  removeTopLevelMountsOf,
  topLevelBodyLimit,
} from "./plugin-manager/top-level-handlers";
import { deregisterVersionedRouters } from "./plugin-manager/versioned-router";
import { matchWellKnownHandler } from "./plugin-manager/well-known";
import { plugins } from "./schema";
import {
  listPluginDataConflicts,
  resolvePluginDataConflict,
  type PluginDataConflict,
} from "./utils/adopt-previous-plugin-data";
import { prepareRuntimeMigrationsFolder } from "./utils/strip-public-schema";
import {
  ObservableContractMap,
  type VersionedContract,
} from "./services/contract-registry";
import type { PluginEventRecorder } from "./services/plugin-event-recorder";
import { groupByBundle } from "./services/plugin-installers/runtime-plugin-files";
import {
  INSTANCE_HEARTBEAT_MS,
  type PluginInstanceStates,
} from "./services/plugin-instance-states";
import {
  registerPluginReadinessCheck,
  type CoreReadinessRegistry,
} from "./services/readiness-registry";
import { ServiceRegistry } from "./services/service-registry";
import type { VerificationServiceImpl } from "./services/verification-service";
import type { WebSocketRouteStoreImpl } from "./services/ws-route-registry";
import {
  runPluginShutdown,
  type PluginShutdownResult,
} from "./shutdown/plugin-shutdown";
import { systemClock, type ShutdownClock } from "./shutdown/run-with-timeout";

/**
 * Collect the qualified ids (`{pluginId}.{ruleId}`) of access rules an ANONYMOUS
 * caller can actually use: a rule at least one procedure with
 * `userType: "public"` requires (the only userType where the anonymous role's
 * rules are consulted), or one its plugin declares `isPublic`. The second covers
 * a rule that a public procedure checks in its handler, which no contract shows.
 * Pure + exported for unit testing.
 */
export function collectAnonymousUsableRuleIds({
  contracts,
  registeredRules,
}: {
  contracts: Iterable<unknown>;
  /** Every registered rule, with its qualified id. */
  registeredRules: Iterable<Pick<AccessRule, "id" | "isPublic">>;
}): string[] {
  const usable = new Set<string>();
  for (const rule of registeredRules) {
    if (rule.isPublic) usable.add(rule.id);
  }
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
        } else {
          kinds.set(resourceType, {
            resourceType,
            label: rule.resourceLabel,
            labelPlural: rule.resourceLabelPlural,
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

export class PluginManager {
  private registry = new ServiceRegistry();
  private pluginRpcRouters = new Map<string, unknown>();
  private pluginHttpHandlers = new PluginHttpHandlers();
  private extensionPointManager = createExtensionPointManager();

  // Access rule registry - stores all registered access rules with pluginId for hook emission
  private registeredAccessRules: (AccessRule & { pluginId: string })[] = [];
  private registeredCapabilities: CapabilityDefinition[] = [];
  // Resource types registered with `env.registerResource`.
  private registeredResourceTypes = new Set<string>();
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
  /** Jobs of plugins that stopped but were not uninstalled, by plugin id. */
  private stoppedJobs = new Map<string, PluginJobs>();

  // Global WebSocket route store for server-level routing
  private wsStore: WebSocketRouteStoreImpl;

  // Global readiness registry — plugins contribute probes, /ready aggregates them
  private readinessRegistry: CoreReadinessRegistry;

  // Audit/error event recorder — wired post-construction in index.ts.
  private eventRecorder: PluginEventRecorder | undefined;

  // Installed packages this instance runs without (package name -> why).
  private skippedPlugins = new Map<string, SkippedPlugin>();

  // Warnings about plugins found before their state was recorded.
  private pluginWarnings = new Map<string, string[]>();

  // Filesystem location plugins are installed into at runtime (set in
  // index.ts), and the shared record of what each instance runs.
  private runtimeDir: string | undefined;
  private instanceStates: PluginInstanceStates | undefined;
  private runtimePlugins: RuntimePlugins | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;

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
      getPluginMetadata: (pluginId) =>
        this.pluginMetadataRegistry.get(pluginId),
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
      getRenamedPlugins: () => this.getRenamedPlugins(),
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
    this.announceAccessRules({ pluginId, accessRules: added });
  }

  /**
   * Announce access rules registered after boot (a plugin installed into the
   * running instance). Before that the loader announces all of them at once.
   */
  private announceAccessRules({
    pluginId,
    accessRules,
  }: {
    pluginId: string;
    accessRules: AccessRule[];
  }): void {
    if (!this.accessRulesAnnounced) return;
    void this.registry
      .get(hostServices.eventBus, corePluginMetadata)
      .then((eventBus) =>
        eventBus.emit({
          hook: coreHooks.accessRulesRegistered,
          payload: { pluginId, accessRules },
        }),
      )
      .catch((error: unknown) =>
        rootLogger.error(
          `Failed to announce the access rules of ${pluginId}:`,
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

  /**
   * Whether an installed plugin does not start on this release. Not only by its
   * declared range: a plugin from before 1.0 declares none and fails on the
   * first API that changed. One that only lacks another plugin (CSP112) does
   * not count: the missing one does, when it was left out here.
   */
  hasIncompatiblePlugins(): boolean {
    return hasPluginThatNeedsUpdate({ skipped: [...this.skippedPlugins.values()] });
  }

  /**
   * The installed frontend packages this instance can serve, with the version
   * it has. A plugin that is not running here has no frontend either, so it is
   * never half loaded; after an upgrade that failed here, the version still
   * running is the one to load.
   */
  servedVersion({
    name,
    version,
  }: {
    name: string;
    /** The version of the shared row, for an instance without runtime plugins. */
    version: string;
  }): string | undefined {
    return this.runtimePlugins
      ? this.runtimePlugins.runningVersion({ packageName: name })
      : version;
  }

  /**
   * Remember and report the plugins this boot left out: as this instance's
   * state (the Plugins page) and as a failed `in-process-load` event, once per
   * distinct message so a restart loop does not flood the log.
   */
  private async reportSkippedPlugins(skipped: SkippedPlugin[]): Promise<void> {
    for (const plugin of skipped) {
      this.skippedPlugins.set(plugin.name, plugin);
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
          `Could not record why ${plugin.name} was left out: ${extractErrorMessage(error)}`,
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

  /**
   * Let this instance run plugins installed at runtime: where it keeps their
   * files, and where it says what it runs.
   */
  enableRuntimePlugins({
    runtimeDir,
    states,
  }: {
    runtimeDir: string;
    states: PluginInstanceStates;
  }): void {
    this.runtimeDir = runtimeDir;
    this.instanceStates = states;
    this.runtimePlugins = new RuntimePlugins({
      state: this.hostState(),
      runtimeDir,
      states,
      teardown: (args) => this.teardownPlugin(args),
      jobsOf: ({ pluginId }) => this.pluginJobs.get(pluginId),
      onLoaded: ({ pluginId, packageName }) =>
        this.recordBackendPlugins([{ packageName, metadataPluginId: pluginId }]),
      forgetStopped: (args) => this.forgetStoppedPlugin(args),
    });
  }

  /** The registries plugins register into, shared by boot and installs. */
  private hostState(): PluginHostState {
    return {
      registry: this.registry,
      pluginRpcRouters: this.pluginRpcRouters,
      pluginHttpHandlers: this.pluginHttpHandlers,
      extensionPointManager: this.extensionPointManager,
      registeredAccessRules: this.registeredAccessRules,
      registeredCapabilities: this.registeredCapabilities,
      registeredResourceTypes: this.registeredResourceTypes,
      onAccessRulesRegistered: (args) => this.announceAccessRules(args),
      db,
      pluginMetadataRegistry: this.pluginMetadataRegistry,
      pluginPaths: this.pluginPaths,
      cleanupHandlers: this.cleanupHandlers,
      shutdownHooks: this.shutdownHooks,
      pluginContractRegistry: this.pluginContractRegistry,
      registerReadinessCheck: ({ pluginId, check }) =>
        registerPluginReadinessCheck({
          registry: this.readinessRegistry,
          pluginId,
          check,
        }),
      trackHookSubscription: ({ pluginId, unsubscribe }) =>
        this.trackHookSubscription(pluginId, unsubscribe),
      trackPluginJobs: ({ pluginId, jobs }) => {
        this.pluginJobs.set(pluginId, jobs);
        this.stoppedJobs.delete(pluginId);
      },
    };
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
   * The registered plugins that were renamed. An id that belongs to another
   * plugin is left out: whatever is stored under it is not theirs to take.
   */
  private getRenamedPlugins(): Array<{
    pluginId: string;
    previousPluginIds: string[];
  }> {
    return [...this.pluginMetadataRegistry.values()].flatMap(
      ({ pluginId, previousPluginIds = [] }) => {
        const own = previousPluginIds.filter(
          (id) =>
            !isBuiltinPluginId({ pluginId: id }) &&
            !this.pluginMetadataRegistry.has(id),
        );
        return own.length > 0 ? [{ pluginId, previousPluginIds: own }] : [];
      },
    );
  }

  /**
   * Renamed plugins whose old and new data both exist, waiting for an
   * administrator (see `adopt-previous-plugin-data.ts`). Only plugins that run
   * here are listed: nothing can be decided for one that is not installed.
   */
  async listDataConflicts(): Promise<PluginDataConflict[]> {
    const conflicts = await listPluginDataConflicts({ pool: adminPool });
    return conflicts.filter((conflict) => this.isOwnConflict(conflict));
  }

  /** The plugin runs here, still names the old id, and nobody else has it. */
  private isOwnConflict({
    pluginId,
    previousPluginId,
  }: Pick<PluginDataConflict, "pluginId" | "previousPluginId">): boolean {
    return this.getRenamedPlugins().some(
      (plugin) =>
        plugin.pluginId === pluginId &&
        plugin.previousPluginIds.includes(previousPluginId),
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
    if (!this.isOwnConflict({ pluginId, previousPluginId })) return false;
    const migrationsFolder = migrationsFolderOf({
      pluginPath: this.pluginPaths.get(pluginId) ?? "",
    });
    const runtime = migrationsFolder
      ? prepareRuntimeMigrationsFolder({ migrationsFolder })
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
      [...this.pluginMetadataRegistry].map(([pluginId, meta]) => [pluginId, meta.title ?? pluginId]),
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
   * actually USE: a registered procedure with `userType: "public"` requires it
   * (the only userType where the anonymous role's granted rules are consulted),
   * or its plugin declares it `isPublic`. Other rules used solely by
   * authenticated/user/service procedures are excluded: granting them to the
   * anonymous role is inert (the auth middleware rejects unauthenticated callers
   * before access rules are checked), so the role editor uses this to avoid
   * misleading "granted but unusable" anonymous permissions.
   */
  getAnonymousUsableAccessRuleIds(): string[] {
    return collectAnonymousUsableRuleIds({
      contracts: this.pluginContractRegistry.values(),
      registeredRules: this.getAllAccessRules(),
    });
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
    const started = new Map<string, PendingInit>();
    await loadPluginsImpl({
      rootRouter,
      manualPlugins,
      manualPluginPaths: options.manualPluginPaths,
      skipDiscovery: options.skipDiscovery,
      deps: {
        ...this.hostState(),
        runtimeDir: this.runtimeDir,
        hostVersion: RELEASE_VERSION,
        onPluginsInitialized: options.onPluginsInitialized,
        onInitOrder: (sortedIds) => {
          this.pluginInitOrder = sortedIds;
        },
        onApiRouteRegistered: () => this.resolveRoutesReady(),
        onAccessRulesAnnounced: () => {
          this.accessRulesAnnounced = true;
        },
        onPluginsSkipped: (skipped) => this.reportSkippedPlugins(skipped),
        onPluginWarnings: async ({ pluginId, warnings }) => {
          this.pluginWarnings.set(pluginId, [
            ...(this.pluginWarnings.get(pluginId) ?? []),
            ...warnings,
          ]);
        },
        onBackendPluginsLoaded: (loaded) => this.recordBackendPlugins(loaded),
        onRuntimePluginStarted: (pending) => {
          if (pending.packageName) started.set(pending.packageName, pending);
        },
        // Left out, not uninstalled: other instances may run it, and its
        // schedules and waiting jobs are there for the version that works.
        unloadPlugin: ({ pluginId }) =>
          this.unloadPlugin({ pluginId, reason: "upgrade" }),
      },
    });
    await this.adoptRuntimePlugins({ started });
    // Defensive: if loadPlugins returned without ever calling the callback
    // (e.g. zero plugins discovered and no api route registered), unblock
    // the server gate anyway — by this point Hono is fully configured.
    this.resolveRoutesReady();
  }

  /**
   * Hand the installed plugins the boot started to the controller that
   * installs, upgrades and removes them from now on, and record what this
   * instance runs.
   */
  private async adoptRuntimePlugins({
    started,
  }: {
    started: ReadonlyMap<string, PendingInit>;
  }): Promise<void> {
    const { runtimePlugins, instanceStates } = this;
    if (!runtimePlugins || !instanceStates) return;
    await instanceStates.heartbeat();
    const running: RunningPlugin[] = [];
    const failed: Array<Parameters<RuntimePlugins["noteFailed"]>[0]> = [];
    for (const rows of groupByBundle(await this.installedRows())) {
      const skipped = rows
        .map((row) => this.skippedPlugins.get(row.name))
        .find((entry) => entry !== undefined);
      if (skipped) {
        failed.push({ rows, code: skipped.code });
      } else {
        const pending = rows
          .map((row) => started.get(row.name))
          .find((entry) => entry !== undefined);
        running.push({
          rows,
          pending,
          module:
            pending?.packageName && pending.backendPlugin
              ? {
                  packageName: pending.packageName,
                  path: pending.pluginPath,
                  backendPlugin: pending.backendPlugin,
                }
              : undefined,
        });
      }
      const pluginId = rows
        .map((row) => row.metadataPluginId)
        .find((id) => id !== null && id !== undefined);
      for (const row of rows) {
        await instanceStates.set({
          pluginName: row.name,
          status: skipped ? "failed" : "running",
          version: row.version,
          digest: row.installedDigest,
          code: skipped?.code ?? null,
          error: skipped?.message ?? null,
          warnings: pluginId ? (this.pluginWarnings.get(pluginId) ?? []) : [],
        });
      }
    }
    // In this order: a failure is remembered with what ran at that time.
    runtimePlugins.adopt(running);
    for (const entry of failed) runtimePlugins.noteFailed(entry);
  }

  /** Every installed package that should run, from the shared table. */
  private async installedRows(): Promise<RuntimePluginRow[]> {
    return db
      .select()
      .from(plugins)
      .where(
        and(eq(plugins.isUninstallable, true), eq(plugins.enabled, true)),
      )
      .orderBy(plugins.id);
  }

  /**
   * Bring this instance to what the shared table says. Runs on every install
   * and uninstall broadcast, and with the heartbeat, so a missed broadcast only
   * delays an instance.
   */
  async syncRuntimePlugins({
    retry,
  }: { retry?: readonly string[] } = {}): Promise<void> {
    await this.runtimePlugins?.reconcile({
      loadRows: () => this.installedRows(),
      retry,
    });
  }

  /**
   * Try an install or an upgrade on THIS instance, then `commit` it. Throws
   * when the plugin does not start: nothing is committed, and what ran before
   * runs again.
   */
  async tryRuntimePlugin({
    rows,
    commit,
  }: {
    rows: readonly RuntimePluginRow[];
    commit: () => Promise<void>;
  }): Promise<void> {
    if (!this.runtimePlugins) {
      throw new PluginInstallError(
        "NOT_IMPLEMENTED",
        "This process cannot install plugins: runtime plugins are switched off for it.",
      );
    }
    await this.runtimePlugins.apply({ rows, commit });
  }

  /** The shared record of what each instance runs. */
  getInstanceStates(): PluginInstanceStates | undefined {
    return this.instanceStates;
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
    loaded: ReadonlyArray<LoadedPackage>,
  ): Promise<void> {
    for (const { packageName, metadataPluginId } of loaded) {
      await db
        .update(plugins)
        .set({ metadataPluginId })
        .where(
          and(
            eq(plugins.name, packageName),
            or(
              isNull(plugins.metadataPluginId),
              ne(plugins.metadataPluginId, metadataPluginId),
            ),
          ),
        );
    }
  }

  /**
   * Remove everything a plugin registered in THIS process. Memory only: never
   * touches shared state (its schema, settings, artifacts, rows). Deleting data
   * is the job of the instance handling an uninstall, see `deletePluginData`.
   *
   * Everything is keyed by the plugin id; the package name only names it in the
   * lifecycle hook.
   */
  private async teardownPlugin({
    pluginId,
    packageName,
    reason,
  }: {
    pluginId: string;
    packageName: string;
    reason: "uninstall" | "upgrade";
  }): Promise<void> {
    const eventBus = await this.registry.get(
      hostServices.eventBus,
      corePluginMetadata,
    );
    await eventBus.emitLocal({
      hook: coreHooks.pluginDeregistering,
      payload: { packageName, metadataPluginId: pluginId, reason },
    });
    await this.unloadPlugin({ pluginId, reason });
  }

  private async unloadPlugin({
    pluginId,
    reason,
  }: {
    pluginId: string;
    reason: "uninstall" | "upgrade";
  }): Promise<void> {
    const jobs = this.pluginJobs.get(pluginId);
    if (jobs && reason === "upgrade") this.stoppedJobs.set(pluginId, jobs);
    await teardownPluginInProcess({
      pluginId,
      reason,
      state: {
        cleanupHandlers: this.cleanupHandlers,
        shutdownHooks: this.shutdownHooks,
        hookSubscriptions: this.hookSubscriptions,
        pluginMetadataRegistry: this.pluginMetadataRegistry,
        pluginPaths: this.pluginPaths,
        pluginJobs: this.pluginJobs,
        removeHttpHandlers: ({ pluginId: owner }) => {
          this.pluginHttpHandlers.removeByOwner({ owner });
          removeTopLevelMountsOf({ owner });
        },
        removeServices: ({ pluginId: owner }) => {
          this.registry.unregisterByOwner({ owner });
          this.registry.allowHostServices({ pluginId: owner });
        },
        removeRouters: ({ pluginId: owner }) =>
          deregisterVersionedRouters({
            routers: this.pluginRpcRouters,
            contracts: this.pluginContractRegistry,
            pluginId: owner,
          }),
        // In place: the loader and the controller hold these very arrays.
        removeAccessRules: ({ pluginId: owner }) => {
          removeWhere(this.registeredAccessRules, (rule) => rule.pluginId === owner);
          removeWhere(
            this.registeredCapabilities,
            (capability) => capability.pluginId === owner,
          );
          for (const type of this.registeredResourceTypes) {
            if (type.startsWith(`${owner}.`)) this.registeredResourceTypes.delete(type);
          }
        },
        removeExtensionPoints: ({ pluginId: owner }) => {
          this.extensionPointManager.removePlugin({ pluginId: owner });
          // Every owner-tracking registry (createOwnedRegistry) drops what
          // the plugin contributed, so an uninstall leaves no ghost entries.
          for (const { registry, ids } of unregisterAllRegistriesByOwner({
            pluginId: owner,
          })) {
            rootLogger.debug(
              `   -> Unregistered ${ids.length} ${registry} contribution(s) of ${owner}`,
            );
          }
        },
        logger: {
          error: (message, error) => rootLogger.error(message, error),
        },
      },
    });
  }

  /**
   * A plugin that did not run here anymore (it failed to start) was
   * uninstalled: cancel the schedules it still has, so they do not keep queueing
   * runs for nobody.
   */
  private async forgetStoppedPlugin({
    pluginId,
  }: {
    pluginId: string;
  }): Promise<void> {
    const jobs = this.stoppedJobs.get(pluginId);
    this.stoppedJobs.delete(pluginId);
    await jobs?.cancelSchedules({ queues: jobs.describe() });
  }

  /**
   * Track a hook subscription for a plugin (for bulk unsubscribe during deregistration)
   */
  trackHookSubscription(pluginId: string, unsubscribe: HookUnsubscribe): void {
    const existing = this.hookSubscriptions.get(pluginId) || [];
    existing.push(unsubscribe);
    this.hookSubscriptions.set(pluginId, existing);
  }

  /** Tell every instance that the installed plugins changed. */
  async broadcastPluginChange({
    packageNames,
    change,
  }: {
    packageNames: readonly string[];
    change: "install" | "uninstall";
  }): Promise<void> {
    rootLogger.info(`📢 Broadcasting ${change}: ${packageNames.join(", ")}`);
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    for (const packageName of packageNames) {
      await (change === "install"
        ? eventBus.emit({
            hook: coreHooks.pluginInstallationRequested,
            payload: { packageName, pluginPath: "" },
          })
        : eventBus.emit({
            hook: coreHooks.pluginDeregistrationRequested,
            payload: { packageName, deleteSchema: false },
          }));
    }
  }

  /**
   * Follow installs and uninstalls made on other instances. Must be called
   * after EventBus is available (after loadPlugins).
   */
  async setupLifecycleListeners(): Promise<void> {
    const eventBus = await this.registry.get(hostServices.eventBus, corePluginMetadata);
    await eventBus.subscribe({
      pluginId: "core",
      hook: coreHooks.pluginInstallationRequested,
      listener: async ({ packageName }) => {
        rootLogger.info(`📥 Received installation request for: ${packageName}`);
        await this.syncRuntimePlugins({ retry: [packageName] });
      },
      options: { mode: "broadcast" },
    });
    await eventBus.subscribe({
      pluginId: "core",
      hook: coreHooks.pluginDeregistrationRequested,
      listener: async ({ packageName }) => {
        rootLogger.info(`📥 Received uninstall request for: ${packageName}`);
        await this.syncRuntimePlugins();
      },
      options: { mode: "broadcast" },
    });
    if (!this.runtimePlugins || !this.instanceStates) return;
    // Catches a change made while this instance was booting, and one whose
    // broadcast never arrived.
    await this.syncRuntimePlugins();
    const { instanceStates } = this;
    this.heartbeat = setInterval(() => {
      instanceStates
        .heartbeat()
        .then(() => this.syncRuntimePlugins())
        .catch((error: unknown) =>
          rootLogger.warn(
            `Could not compare the installed plugins: ${extractErrorMessage(error)}`,
          ),
        );
    }, INSTANCE_HEARTBEAT_MS);
    this.heartbeat.unref?.();
    rootLogger.debug("🔗 Lifecycle listeners registered");
  }

  /** Stop following, and take this instance off the list. */
  async leaveCluster(): Promise<void> {
    clearInterval(this.heartbeat);
    await this.instanceStates?.leave();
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
}

/** Remove the matching entries of an array that others hold a reference to. */
function removeWhere<T>(list: T[], matches: (item: T) => boolean): void {
  for (let index = list.length - 1; index >= 0; index--) {
    if (matches(list[index]!)) list.splice(index, 1);
  }
}
