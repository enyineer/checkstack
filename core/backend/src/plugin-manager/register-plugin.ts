import {
  coreServices,
  type BackendPlugin,
  type CleanupHandler,
  type HookUnsubscribe,
  type PluginReadinessCheck,
  type SafeDatabase,
  type ShutdownHook,
} from "@checkstack/backend-api";
import { createPluginEnv, hostServices } from "@checkstack/backend-api/host";
import {
  countLabel,
  type AccessRule,
  type CapabilityDefinition,
  type PluginMetadata,
} from "@checkstack/common";
import { corePluginMetadata, pluginError } from "@checkstack/common/host";
import type { QueueManager } from "@checkstack/queue-api";
import type { AnyContractRouter } from "@orpc/contract";
import { rootLogger } from "../logger";
import type { ServiceRegistry } from "../services/service-registry";
import type { ExtensionPointManager } from "./extension-points";
import type { PluginHttpHandler } from "./plugin-http-handlers";
import { hostPluginMetadata } from "./plugin-identity";
import { createPluginJobs, type PluginJobs } from "./plugin-jobs";
import { createResourceRegistrar } from "./resource-registration";
import { registerPluginSettings } from "./settings-registry";
import { eraseInit, type PendingInit } from "./types";

/** The process-wide registries a plugin registers into. */
export interface PluginHostState {
  registry: ServiceRegistry;
  pluginRpcRouters: Map<string, unknown>;
  pluginHttpHandlers: Map<string, PluginHttpHandler>;
  extensionPointManager: ExtensionPointManager;
  registeredAccessRules: (AccessRule & { pluginId: string })[];
  /** Backing list of every registered capability (appended by `registerCapabilities`). */
  registeredCapabilities: CapabilityDefinition[];
  /** Every type registered with `env.registerResource`, `<pluginId>.<noun>`. */
  registeredResourceTypes: Set<string>;
  /** Announces rules registered after boot; before it, the loader does. */
  onAccessRulesRegistered?: (args: {
    pluginId: string;
    accessRules: AccessRule[];
  }) => void;
  db: SafeDatabase<Record<string, unknown>>;
  /** pluginId -> metadata, for request-time context injection. */
  pluginMetadataRegistry: Map<string, PluginMetadata>;
  /** pluginId -> package directory, for a plugin that has one (its migrations). */
  pluginPaths?: Map<string, string>;
  /** pluginId -> cleanup handlers (registration order, executed LIFO). */
  cleanupHandlers: Map<string, CleanupHandler[]>;
  /** pluginId -> shutdown hooks (registration order, run LIFO at shutdown). */
  shutdownHooks: Map<string, ShutdownHook[]>;
  /** pluginId -> contract, for OpenAPI generation. */
  pluginContractRegistry: Map<string, AnyContractRouter>;
  /**
   * Adds a plugin's readiness probe to the host's `/.checkstack/ready` registry, namespaced
   * as `<pluginId>.<name>` and owned by the plugin (removed on uninstall).
   */
  registerReadinessCheck: (args: {
    pluginId: string;
    check: PluginReadinessCheck;
  }) => void;
  /** Keeps every hook subscription a plugin makes, so an uninstall removes it. */
  trackHookSubscription?: (args: {
    pluginId: string;
    unsubscribe: HookUnsubscribe;
  }) => void;
  /** Receives each plugin's started jobs and workers (stopped on uninstall). */
  trackPluginJobs?: (args: { pluginId: string; jobs: PluginJobs }) => void;
}

/** The name diagnostics use for a module: its id, its package, else its path. */
function describePlugin({
  backendPlugin,
  pluginName,
  pluginPath,
}: {
  backendPlugin: BackendPlugin | undefined;
  pluginName?: string;
  pluginPath: string;
}): string {
  return (
    backendPlugin?.metadata?.pluginId || pluginName || pluginPath || "unknown"
  );
}

/** The error for a package whose backend entry point exports no plugin. */
export function noBackendExportError(
  args: Parameters<typeof describePlugin>[0],
) {
  return pluginError({
    code: "CSP101",
    message:
      `Plugin '${describePlugin(args)}' has no backend register() export and was skipped. ` +
      `Default-export createBackendPlugin({ ... }) from its backend entry point. ` +
      `If this package is a library rather than a plugin, set its package.json ` +
      `"checkstack.type" to "tooling" (or "backend-api" for a plugin's contract package).`,
  });
}

/**
 * Register one plugin: run its `register` against the host's registries.
 *
 * The ONE registration path. Boot, a runtime install, an upgrade and the dev
 * server all come through here, and the rules live in `createPluginEnv`, which
 * the test harness uses too.
 *
 * @returns the plugin's pending init, or `undefined` when it declares none.
 */
export async function registerPlugin({
  backendPlugin,
  pluginPath,
  pluginName,
  runtimeInstalled = false,
  pendingInits,
  providedBy,
  deps,
  queueManager,
}: {
  /**
   * The plugin module's default export. Possibly `undefined`: a package
   * mis-typed as `checkstack.type: "backend"` may have no default export.
   */
  backendPlugin: BackendPlugin | undefined;
  pluginPath: string;
  /** npm package name. Decides first-party-ness; names the package in errors. */
  pluginName?: string;
  /** Installed into this instance, rather than shipped with the platform. */
  runtimeInstalled?: boolean;
  pendingInits: PendingInit[];
  providedBy: Map<string, string>;
  deps: PluginHostState;
  /** Absent only in tests that never register a job or worker. */
  queueManager?: QueueManager;
}): Promise<PendingInit | undefined> {
  if (!backendPlugin || typeof backendPlugin.register !== "function") {
    const error = noBackendExportError({
      backendPlugin,
      pluginName,
      pluginPath,
    });
    // A package somebody installed on purpose must not vanish silently.
    if (runtimeInstalled) throw error;
    rootLogger.warn(error.message);
    return undefined;
  }

  const metadata = hostPluginMetadata({
    metadata: backendPlugin.metadata,
    packageName: pluginName,
    runtimeInstalled,
  });
  const { pluginId } = metadata;
  if (runtimeInstalled) deps.registry.denyHostServices({ pluginId });
  deps.pluginMetadataRegistry.set(pluginId, metadata);
  if (pluginPath) deps.pluginPaths?.set(pluginId, pluginPath);

  const registerAccessRules = (accessRules: AccessRule[]) => {
    const known = new Set(deps.registeredAccessRules.map((r) => r.id));
    const added = accessRules
      .map((rule) => ({ ...rule, pluginId, id: `${pluginId}.${rule.id}` }))
      .filter((rule) => !known.has(rule.id));
    if (added.length === 0) return;
    deps.registeredAccessRules.push(...added);
    deps.onAccessRulesRegistered?.({ pluginId, accessRules: added });
    rootLogger.debug(
      `   -> Registered ${countLabel({ count: added.length, singular: "access rule" })} for ${pluginId}`,
    );
  };
  const resources = createResourceRegistrar({
    metadata,
    registerAccessRules,
    registerCapabilities: (capabilities) =>
      deps.registeredCapabilities.push(...capabilities),
    // Read as core: the PLATFORM publishes on the plugin's behalf, and a
    // runtime-installed plugin is denied host services.
    getResolverRegistry: () =>
      deps.registry.get(hostServices.resourceResolverRegistry, corePluginMetadata),
  });

  const jobs = createPluginJobs({
    pluginId,
    queueManager,
    getLogger: () => deps.registry.get(coreServices.logger, { pluginId }),
  });
  deps.trackPluginJobs?.({ pluginId, jobs });
  const userDeletedHandlers: NonNullable<PendingInit["userDeletedHandlers"]> =
    [];
  let pending: PendingInit | undefined;

  const { register } = createPluginEnv({
    metadata,
    sink: {
      init: (args) => {
        const erased = eraseInit({
          init: args.init,
          afterPluginsReady: args.afterPluginsReady,
        });
        pending = {
          metadata,
          packageName: pluginName,
          backendPlugin,
          runtimeInstalled,
          pluginPath,
          deps: args.deps,
          clients: args.clients,
          jobs,
          userDeletedHandlers,
          contributes: args.contributes,
          init: resources.wrapInit(erased.init),
          afterPluginsReady: erased.afterPluginsReady,
          schema: args.schema,
        };
        pendingInits.push(pending);
      },
      registerJob: jobs.registerJob,
      registerWorker: jobs.registerWorker,
      onUserDeleted: ({ handler, workerGroup }) => {
        userDeletedHandlers.push({
          handler,
          workerGroup: workerGroup ?? "user-cleanup",
        });
      },
      service: ({ ref, impl }) => {
        deps.registry.register(ref, impl, { owner: pluginId });
        providedBy.set(ref.id, pluginId);
        rootLogger.debug(`   -> Registered service '${ref.id}'`);
      },
      serviceFactory: ({ ref, factory }) => {
        deps.registry.registerFactory(ref, (consumer) => factory({ consumer }), {
          owner: pluginId,
        });
        providedBy.set(ref.id, pluginId);
        rootLogger.debug(`   -> Registered bound service '${ref.id}'`);
      },
      // The consumer identity is THIS plugin, the correct audit identity for
      // scoped factories.
      getService: (ref) => deps.registry.get(ref, metadata),
      extensionPoint: ({ ref, create }) =>
        deps.extensionPointManager.registerExtensionPoint({
          ref,
          create,
          owner: pluginId,
          ownerRemovable: runtimeInstalled,
        }),
      contributionHandle: (ref) =>
        deps.extensionPointManager.getExtensionPoint({ ref, plugin: metadata }),
      accessRules: registerAccessRules,
      resource: ({ resource, options }) => {
        const registration = resources.registerResource(resource, options);
        deps.registeredResourceTypes.add(resource.type);
        return registration;
      },
      capabilities: (capabilities) => {
        resources.noteDeclaredCapabilities(capabilities);
        deps.registeredCapabilities.push(...capabilities);
        rootLogger.debug(
          `   -> Registered ${countLabel({ count: capabilities.length, singular: "capability", plural: "capabilities" })} for ${pluginId}`,
        );
      },
      settings: ({ definition, ...options }) =>
        registerPluginSettings({
          pluginId,
          registry: deps.registry,
          definition,
          options,
        }),
      cleanup: (cleanup) => {
        const existing = deps.cleanupHandlers.get(pluginId) ?? [];
        deps.cleanupHandlers.set(pluginId, [...existing, cleanup]);
        rootLogger.debug(
          `   -> Registered cleanup handler '${cleanup.name}' for ${pluginId}`,
        );
      },
      readinessCheck: (check) =>
        deps.registerReadinessCheck({ pluginId, check }),
      shutdownHook: (hook) => {
        const existing = deps.shutdownHooks.get(pluginId) ?? [];
        deps.shutdownHooks.set(pluginId, [...existing, hook]);
        rootLogger.debug(
          `   -> Registered shutdown hook '${hook.name}' for ${pluginId}`,
        );
      },
    },
  });
  await register(backendPlugin);

  // Resources whose rules no declared capability claims get derived defaults.
  resources.finalize();
  return pending;
}
