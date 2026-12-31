import {
  isQualifiedBy,
  type CapabilityDefinition,
  type PluginMetadata,
} from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import type {
  BackendPlugin,
  BackendPluginRegistry,
  CleanupHandler,
  PluginReadinessCheck,
  RegisterResourceOptions,
  ResourceRegistration,
  ShutdownHook,
} from "./plugin-system";
import type { ExtensionPoint, ExtensionPointFactory } from "./extension-point";
import type { ServiceRef } from "./service-ref";

type InitArgs = Parameters<BackendPluginRegistry["registerInit"]>[0];

/**
 * Where one plugin's declarations end up. The platform's plugin manager stores
 * them in its registries; `createTestPlugin` records them for assertions.
 *
 * A sink only STORES. Every rule about what a plugin may declare, and when,
 * lives in {@link createPluginEnv}, so a plugin meets the same rules at boot,
 * when it is installed into a running instance, under the dev server and in a
 * unit test.
 */
export interface PluginEnvSink {
  init(args: InitArgs): void;
  registerJob: BackendPluginRegistry["registerJob"];
  registerWorker: BackendPluginRegistry["registerWorker"];
  onUserDeleted: BackendPluginRegistry["onUserDeleted"];
  service(args: { ref: ServiceRef<unknown>; impl: unknown }): void;
  serviceFactory: BackendPluginRegistry["registerServiceFactory"];
  getService: BackendPluginRegistry["getService"];
  extensionPoint(args: {
    ref: ExtensionPoint<unknown>;
    create: ExtensionPointFactory<unknown>;
  }): void;
  /** The handle of `ref`, bound to this plugin. */
  contributionHandle(ref: ExtensionPoint<unknown>): unknown;
  accessRules: BackendPluginRegistry["registerAccessRules"];
  resource(args: {
    resource: Parameters<BackendPluginRegistry["registerResource"]>[0]["resource"];
    options: RegisterResourceOptions;
  }): ResourceRegistration;
  capabilities(capabilities: readonly CapabilityDefinition[]): void;
  settings: BackendPluginRegistry["registerSettings"];
  cleanup(cleanup: CleanupHandler): void;
  readinessCheck(check: PluginReadinessCheck): void;
  shutdownHook(hook: ShutdownHook): void;
}

/**
 * A plugin may only register capabilities it owns: the capability's `pluginId`
 * (taken from the `pluginMetadata` passed to `defineCapabilities`) must equal
 * the registering plugin's id. Without this a plugin could register a
 * capability under another plugin's namespace.
 */
export function assertCapabilitiesOwnedBy({
  pluginId,
  capabilities,
}: {
  pluginId: string;
  capabilities: readonly CapabilityDefinition[];
}): void {
  const foreign = capabilities.filter(
    (capability) => capability.pluginId !== pluginId,
  );
  if (foreign.length === 0) return;
  throw pluginError({
    code: "CSP406",
    message: `Plugin '${pluginId}' tried to register capabilities owned by another plugin: ${foreign
      .map((capability) => capability.id)
      .join(", ")}. Define them with this plugin's own pluginMetadata.`,
  });
}

/**
 * An extension point created with `initBeforeConsumersOf` (the queue and cache
 * backends) only works when its contributor initializes BEFORE the consumers of
 * those services, and the host orders inits from `registerInit({ contributes })`.
 * A contributor that forgets `contributes` would be initialized in the wrong
 * order and the manager would run without its backend, so the host refuses the
 * contribution instead of letting it silently misorder.
 */
function assertOrderingDeclared({
  ref,
  pluginId,
  contributes,
}: {
  ref: ExtensionPoint<unknown>;
  pluginId: string;
  contributes: readonly ExtensionPoint<unknown>[];
}): void {
  const before = ref.initBeforeConsumersOf ?? [];
  if (before.length === 0) return;
  if (contributes.some((point) => point.id === ref.id)) return;
  throw pluginError({
    code: "CSP202",
    message:
      `Plugin '${pluginId}' contributes to extension point '${ref.id}' without declaring it. ` +
      `Add \`contributes: [<the extension point>]\` to its registerInit(): the host orders ` +
      `this plugin's init before the consumers of ${before.map((service) => `'${service.id}'`).join(", ")}, ` +
      `and without it the contribution would arrive after they started.`,
  });
}

/** The environment of one plugin and the switch that ends its `register` phase. */
export interface PluginEnv {
  env: BackendPluginRegistry;
  /**
   * Run the plugin's `register(env)` and close the phase. A synchronous
   * `register` has run, and thrown, when this returns.
   */
  register(plugin: Pick<BackendPlugin, "register">): Promise<void>;
}

/**
 * Build the `env` a plugin's `register` receives: the ONE place that decides
 * what a plugin may declare.
 *
 * `metadata.firstParty` is the host's verdict (`false` for a package that does
 * not ship with the platform). It turns on the namespace rule for ids that
 * built-in plugins chose before the rule existed.
 */
export function createPluginEnv({
  metadata,
  sink,
}: {
  metadata: PluginMetadata;
  sink: PluginEnvSink;
}): PluginEnv {
  const { pluginId } = metadata;
  // `register` DECLARES; it never contributes. Contributions happen in `init`,
  // where the services they need exist.
  let registering = true;
  let declaredInit: InitArgs | undefined;

  const assertDeclaring = (what: string): void => {
    if (registering) return;
    throw pluginError({
      code: "CSP208",
      message: `Plugin '${pluginId}' called env.${what} after register() had returned. Declare it in register(): the host reads what a plugin offers before it orders and initializes the plugins.`,
    });
  };

  const assertServiceIdOwned = (ref: ServiceRef<unknown>): void => {
    if (metadata.firstParty !== false) return;
    if (isQualifiedBy({ id: ref.id, pluginId })) return;
    throw pluginError({
      code: "CSP212",
      message: `Plugin '${pluginId}' cannot provide the service '${ref.id}': its id must start with '${pluginId}.'. Create the ref as createServiceRef("${pluginId}.<name>").`,
    });
  };

  const env: BackendPluginRegistry = {
    registerInit: (args) => {
      assertDeclaring("registerInit(...)");
      if (declaredInit) {
        throw pluginError({
          code: "CSP114",
          message: `Plugin '${pluginId}' called registerInit twice. Call it exactly once from register().`,
        });
      }
      declaredInit = args as unknown as InitArgs;
      sink.init(declaredInit);
    },
    registerJob: sink.registerJob,
    registerWorker: sink.registerWorker,
    onUserDeleted: sink.onUserDeleted,
    registerService: ({ ref, impl }) => {
      assertServiceIdOwned(ref);
      sink.service({ ref, impl });
    },
    registerServiceFactory: ({ ref, factory }) => {
      assertServiceIdOwned(ref);
      sink.serviceFactory({ ref, factory });
    },
    getService: sink.getService,
    registerExtensionPoint: ({ ref, create }) => {
      assertDeclaring(`registerExtensionPoint({ ref: '${ref.id}' })`);
      if (metadata.firstParty === false && !isQualifiedBy({ id: ref.id, pluginId })) {
        throw pluginError({
          code: "CSP302",
          message: `Plugin '${pluginId}' cannot offer the extension point '${ref.id}': its id must start with '${pluginId}.'.`,
        });
      }
      sink.extensionPoint({
        ref: ref as ExtensionPoint<unknown>,
        create: create as ExtensionPointFactory<unknown>,
      });
    },
    getExtensionPoint: <T>(ref: ExtensionPoint<T>): T => {
      if (registering) {
        throw pluginError({
          code: "CSP201",
          message:
            `Plugin '${pluginId}' called env.getExtensionPoint('${ref.id}') from register(). ` +
            `register() only declares (registerInit, registerService, registerExtensionPoint, ` +
            `registerResource, registerCapabilities). Contribute from init, where the services ` +
            `your contribution needs exist.`,
        });
      }
      assertOrderingDeclared({
        ref: ref as ExtensionPoint<unknown>,
        pluginId,
        contributes: declaredInit?.contributes ?? [],
      });
      return sink.contributionHandle(ref as ExtensionPoint<unknown>) as T;
    },
    registerAccessRules: sink.accessRules,
    registerResource: ({ resource, ...options }) => {
      assertDeclaring(`registerResource({ resource: '${resource.type}' })`);
      if (resource.pluginId !== pluginId) {
        throw pluginError({
          code: "CSP406",
          message: `Plugin '${pluginId}' tried to register the resource '${resource.type}' owned by '${resource.pluginId}'. Define it with this plugin's own pluginMetadata.`,
        });
      }
      return sink.resource({
        resource: resource as Parameters<PluginEnvSink["resource"]>[0]["resource"],
        options,
      });
    },
    registerCapabilities: (capabilities) => {
      assertDeclaring("registerCapabilities(...)");
      assertCapabilitiesOwnedBy({ pluginId, capabilities });
      sink.capabilities(capabilities);
    },
    registerSettings: sink.settings,
    registerCleanup: (cleanup) => sink.cleanup(cleanup),
    registerReadinessCheck: (check) => sink.readinessCheck(check),
    registerShutdownHook: (hook) => sink.shutdownHook(hook),
  };

  const done = () => {
    registering = false;
  };

  return {
    env,
    register: (plugin) => {
      let result: void | Promise<void>;
      try {
        result = plugin.register(env);
      } catch (error) {
        done();
        throw error;
      }
      if (result instanceof Promise) return result.finally(done);
      done();
      return Promise.resolve();
    },
  };
}
