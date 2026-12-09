import {
  createBackendPlugin,
  coreServices,
  createServiceRef,
} from "@checkstack/backend-api";
import {
  pluginMetadata,
  secretsAccessRules,
  secretsCapabilities,
  secretsContract,
  secretsResourceTypes,
  secretsSettingsPage,
} from "@checkstack/secrets-common";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage, type PluginMetadata } from "@checkstack/common";
import { registerSearchProvider } from "@checkstack/command-backend";
import * as schema from "./schema";
import {
  createSecretPolicyStore,
} from "./policy-store";
import {
  createSecretReferenceRegistry,
  secretReferenceExtensionPoint,
  type SecretReferenceContributor,
} from "./secret-reference";
import type { SecretWriteLifecycle } from "./admin-service";
import {
  secretBackendExtensionPoint,
  type SecretBackend,
} from "./secret-backend";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import {
  createSecretResolverService,
  type SecretResolverService,
} from "./resolver-service";
import {
  createSecretAdminService,
  type SecretAdminService,
} from "./admin-service";
import {
  createInternalSecretsService,
  type InternalSecretsService,
} from "./internal-secrets-service";
import {
  createBackendConfigStore,
  type BackendConfigStore,
} from "./backend-config-store";
import { createActiveBackendStore } from "./active-backend";
import { createSecretsRouter } from "./router";
import { secretsChangedHook } from "./hooks";

/** Built-in default backend id. The local backend plugin registers under this. */
const DEFAULT_BACKEND_ID = "local";

/**
 * Cross-plugin secret resolution service. Consumer plugins (gitops,
 * automation, healthcheck) inject this to resolve `${{ secrets.NAME }}`
 * templates and a run's least-privilege env allowlist against the active
 * backend. Service-typed and backend-only — never exposed to a browser.
 */
export const secretResolverRef = createServiceRef<SecretResolverService>(
  "secrets.resolver",
);

/**
 * Cross-plugin secret administration service. Consumers (e.g. gitops)
 * inject this to manage secrets through the active backend so there is a
 * single source of truth. Metadata/write only — never returns a value.
 */
export const secretAdminRef = createServiceRef<SecretAdminService>(
  "secrets.admin",
);

/**
 * Cross-plugin service for platform-INTERNAL secrets (registry token,
 * connection credentials, …). Always backed by the local backend (never
 * Vault, which is read-through), so internal writes never break when an
 * external backend is active. Hidden from the user-facing Secrets UI.
 * Backend-only — never exposed to a browser.
 */
export const internalSecretsRef = createServiceRef<InternalSecretsService>(
  "secrets.internal",
);

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    const backends = createSecretBackendRegistry();

    // Bridge holders set in init()/afterPluginsReady() and read by the router
    // and admin-service closures wired below. Pod-local setup handles, never
    // queryable current state, so they are scale-safe (mirrors
    // healthcheck-backend's `storedEmitHook`).
    let configStore: BackendConfigStore | undefined;
    let lifecycle: SecretWriteLifecycle | undefined;
    const referenceRegistry = createSecretReferenceRegistry();
    let emitChangedSink:
      | ((input: {
          name: string;
          change: "created" | "rotated" | "deleted";
        }) => Promise<void>)
      | undefined;

    env.registerAccessRules(secretsAccessRules);
    env.registerCapabilities(Object.values(secretsCapabilities));

    // Owning plugins (health checks, automations, integrations, GitOps,
    // telemetry) report where they reference secrets; buffered behind the
    // extension point so load order does not matter.
    env.registerExtensionPoint(secretReferenceExtensionPoint, {
      contribute: (
        contributor: SecretReferenceContributor,
        _metadata: PluginMetadata,
      ) => {
        referenceRegistry.contribute(contributor);
      },
    });

    env.registerExtensionPoint(secretBackendExtensionPoint, {
      registerSecretBackend: (
        backend: SecretBackend,
        _metadata: PluginMetadata,
      ) => {
        backends.register(backend);
      },
    });

    // The active backend id is config-selected (persisted via the config
    // store, set in `init`). Falls back to the local backend when no choice
    // is persisted or the persisted choice is not currently registered.
    const fallbackBackendId = (): string => {
      if (backends.has(DEFAULT_BACKEND_ID)) return DEFAULT_BACKEND_ID;
      const ids = backends.ids();
      if (ids.length === 0) {
        throw new Error(
          "No secret backend is registered. Ensure secrets-backend-local is installed.",
        );
      }
      return ids[0];
    };

    const getActiveBackendId = async (): Promise<string> => {
      const store = configStore;
      const redacted = await store?.loadRedacted();
      const persisted = redacted?.activeBackend;
      if (persisted && backends.has(persisted)) return persisted;
      return fallbackBackendId();
    };

    const setActiveBackendId = async (id: string): Promise<void> => {
      const store = configStore;
      if (!store) {
        throw new Error("Backend config store is not initialized yet.");
      }
      const current = (await store.load()) ?? { activeBackend: id };
      await store.save({ ...current, activeBackend: id });
    };

    // SecretStore backed by whichever backend is active — switching the
    // active backend (local → vault) re-routes resolution with no other
    // change. Throws on a missing secret so a required reference fails clearly.
    const secretStore = createActiveBackendStore({
      backends,
      getActiveBackendId,
    });

    const resolver = createSecretResolverService({ secretStore });
    env.registerService(secretResolverRef, resolver);

    const emitChanged = async (input: {
      name: string;
      change: "created" | "rotated" | "deleted";
    }): Promise<void> => {
      await emitChangedSink?.(input);
    };

    const getActiveBackend = async (): Promise<SecretBackend> =>
      backends.get(await getActiveBackendId());

    const adminService = createSecretAdminService({
      getActiveBackend,
      onChanged: emitChanged,
      getLifecycle: () => lifecycle,
      // No logger in the register() phase; the short-secret warning is
      // surfaced on the user-facing setSecret RPC (router, which has one).
    });
    env.registerService(secretAdminRef, adminService);

    // Internal secrets always use the local backend (always-writable),
    // never the active external backend.
    const internalSecrets = createInternalSecretsService({
      getLocalBackend: () => backends.get(DEFAULT_BACKEND_ID),
    });
    env.registerService(internalSecretsRef, internalSecrets);

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        config: coreServices.config,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        logger,
        rpc,
        rpcClient,
        config,
        database,
        resourceResolverRegistry,
      }) => {
        logger.debug("🔐 Initializing Secrets Backend...");

        const resolvedConfigStore = createBackendConfigStore({ config });
        configStore = resolvedConfigStore;
        const resolvedPolicyStore = createSecretPolicyStore({ db: database });

        // Every write (central UI, agent, gitops proxy) stamps Checkstack's
        // rotation record; every delete drops the policy row and the secret's
        // team grants, so a later secret with the same NAME never inherits a
        // stale owner.
        lifecycle = {
          afterSet: async ({ name }) => {
            await resolvedPolicyStore.recordRotation({ name, at: new Date() });
          },
          afterDelete: async ({ name }) => {
            await resolvedPolicyStore.delete({ name });
            try {
              await rpcClient.forPlugin(AuthApi).deleteObjectRelations({
                objectType: secretsResourceTypes.secret,
                objectId: name,
              });
            } catch (error) {
              logger.warn(
                `Failed to delete team grants of secret "${name}": ${extractErrorMessage(error)}`,
              );
            }
          },
        };

        // Team grants are stored as opaque secrets.secret:<name> rows; let the
        // Teams admin UI render and search them by name.
        resourceResolverRegistry.register(secretsResourceTypes.secret, {
          resolveNames: async (ids) => {
            const all = await adminService.list();
            const names = new Set(all.map((m) => m.name));
            return new Map(ids.filter((id) => names.has(id)).map((id) => [id, id]));
          },
          search: async (query, limit) => {
            const q = query.toLowerCase();
            const all = await adminService.list();
            return all
              .filter((m) => m.name.toLowerCase().includes(q))
              .slice(0, limit)
              .map((m) => ({ id: m.name, name: m.name }));
          },
        });

        const router = createSecretsRouter({
          backends,
          getActiveBackendId,
          setActiveBackendId,
          emitChanged,
          logger,
          policyStore: resolvedPolicyStore,
          lifecycle,
          listReferenceContributors: () => referenceRegistry.list(),
          lastCheckStore: {
            load: async () => {
              const stored = await resolvedConfigStore.loadRedacted();
              return stored?.lastCheck;
            },
            save: async (lastCheck) => {
              const current = (await resolvedConfigStore.load()) ?? {
                activeBackend: await getActiveBackendId(),
              };
              await resolvedConfigStore.save({ ...current, lastCheck });
            },
          },
        });
        rpc.registerRouter(router, secretsContract);

        // Settings > Organization > Secrets: palette results + the
        // `command.findSettings` agent tool, gated by the descriptor's gates.
        registerSearchProvider({
          pluginMetadata,
          settings: { pages: [secretsSettingsPage] },
        });

        logger.debug("✅ Secrets Backend initialized.");
      },

      afterPluginsReady: async ({ logger, emitHook }) => {
        emitChangedSink = async (input) => {
          await emitHook(secretsChangedHook, input);
        };
        logger.debug("✅ Secrets Backend afterPluginsReady complete.");
      },
    });
  },
});

// ─── Public surface ──────────────────────────────────────────────────────

export {
  secretReferenceExtensionPoint,
  aggregateSecretUsage,
  type SecretReferenceContributor,
  type SecretReferenceCandidate,
  type SecretReferenceExtensionPoint,
} from "./secret-reference";
export { collectSecretReferenceCandidates } from "./reference-candidates";
export {
  secretBackendExtensionPoint,
  type SecretBackend,
  type SecretBackendExtensionPoint,
} from "./secret-backend";
export {
  createSecretBackendRegistry,
  type SecretBackendRegistry,
} from "./secret-backend-registry";
export {
  resolveSecretsBySchema,
  type SecretStore,
  type SecretResolutionResult,
} from "./secret-resolver";
export {
  walkSecretFields,
  type SecretFieldVisit,
} from "./walk-secret-fields";
export {
  extractScopeSecrets,
  inflateScopeSecrets,
  collectScopeSecretValues,
  redactSecretFields,
  mergeSecretFields,
  listPopulatedSecretKeys,
  deleteScopeSecrets,
  pruneScopeSecrets,
  MissingSecretIdError,
  type ConfigSecretChannel,
} from "./config-secret-channel";
export {
  createSecretResolverService,
  type SecretResolverService,
} from "./resolver-service";
export {
  createSecretAdminService,
  type SecretAdminService,
} from "./admin-service";
export {
  createInternalSecretsService,
  type InternalSecretsService,
} from "./internal-secrets-service";
export {
  createMaskingContext,
  EMPTY_MASKING_CONTEXT,
  type SecretMaskingContext,
} from "./masking-context";
export { secretsChangedHook } from "./hooks";
