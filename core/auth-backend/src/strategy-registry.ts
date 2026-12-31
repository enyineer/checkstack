import {
  createOwnedRegistry,
  enforceConfigBounds,
  type OwnedRegistryEntry,
} from "@checkstack/backend-api";
import {
  LEGACY_AUTH_STRATEGY_OWNERS,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import {
  PASSWORD_ACCOUNT_PROVIDER_ID,
  type AuthStrategyKind,
} from "@checkstack/auth-common";
import {
  extractErrorMessage,
  isQualifiedBy,
  resolveText,
} from "@checkstack/common";
import { validateStrategySchema } from "./utils/validate-schema";

export interface AuthStrategyRegistry {
  /** Validate and register a strategy; throws on an invalid or duplicate one. */
  register(args: {
    strategy: AuthStrategy<unknown>;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void;
  /** The registered strategies, in registration order. */
  list(): AuthStrategy<unknown>[];
  /** One strategy by its id. */
  get(args: { id: string }): AuthStrategy<unknown> | undefined;
  /** The strategies one plugin contributed. */
  ownedBy(args: { pluginId: string }): AuthStrategy<unknown>[];
  /** The strategies of a kind, in registration order. */
  ofKind(args: { kind: AuthStrategyKind }): AuthStrategy<unknown>[];
  /** The one `local-credential` strategy (email and password), when installed. */
  localCredential(): AuthStrategy<unknown> | undefined;
}

/**
 * Throw unless `id` may be registered by `pluginId`: it is qualified by the
 * plugin (`<pluginId>.<local>`), or it is one of the legacy ids that predate
 * the qualified-id rule AND the plugin is the one that owns it. Legacy ids are
 * persisted (config rows, `account.providerId`) and registered at identity
 * providers (callback URLs), so they cannot be migrated to qualified ids.
 */
export function assertStrategyIdOwned({
  id,
  pluginId,
}: {
  id: string;
  pluginId: string;
}): void {
  if (isQualifiedBy({ id, pluginId })) return;
  const legacyOwner = LEGACY_AUTH_STRATEGY_OWNERS[id];
  if (legacyOwner === pluginId) return;
  if (legacyOwner !== undefined) {
    throw new Error(
      `Plugin '${pluginId}': strategy id "${id}" is reserved for plugin '${legacyOwner}'.`,
    );
  }
  throw new Error(
    `Plugin '${pluginId}': strategy id "${id}" must be qualified as "${pluginId}.<id>".`,
  );
}

/**
 * The registry behind `authStrategyExtensionPoint`. Built on
 * `createOwnedRegistry`: a second strategy with the same id throws naming both
 * plugins, an id must belong to its plugin (see {@link assertStrategyIdOwned}),
 * and an uninstalled plugin's strategy is removed (its `dispose` runs).
 */
export function createAuthStrategyRegistry({
  onDisposeError,
}: {
  /** A `dispose` that threw or rejected; the removal still completes. */
  onDisposeError?: (args: { id: string; error: unknown }) => void;
} = {}): AuthStrategyRegistry {
  // `idMode: "global"`: ids are persisted unqualified for the four built-in
  // strategies; `assertStrategyIdOwned` (below) is the ownership check.
  const strategies = createOwnedRegistry<AuthStrategy<unknown>>({
    name: "auth.strategy",
    idMode: "global", notNamespaced: "ids are checked by assertStrategyIdOwned in validate",
    onRemoved: ({ definition, id }) => {
      try {
        const disposed = definition.dispose?.();
        void Promise.resolve(disposed).catch((error: unknown) =>
          onDisposeError?.({ id, error }),
        );
      } catch (error) {
        onDisposeError?.({ id, error });
      }
    },
    validate: ({ definition: s, owner }) => {
      try {
        assertStrategyIdOwned({ id: s.id, pluginId: owner.pluginId });
        if (resolveText(s.label).trim() === "") {
          throw new Error("a strategy needs a label");
        }
        // The strategy schema must not have required fields without defaults.
        validateStrategySchema(s.config.schema, s.id);
        // Every config field is described and bounded (no unbounded
        // string / number / array reaches an admin form or a stored config).
        enforceConfigBounds({
          label: `sign-in method "${s.id}"`,
          schema: s.config.schema,
        });
        // `Versioned` asserts its own migration chain at construction, so a
        // version that disagrees with the chain never reaches this point.
        assertKindContract({ strategy: s });
      } catch (error) {
        throw new Error(
          `Failed to register authentication strategy "${s.id}": ${extractErrorMessage(error)}`,
        );
      }
    },
  });

  const localCredentialEntry = ():
    OwnedRegistryEntry<AuthStrategy<unknown>> | undefined =>
    strategies
      .entries()
      .find((entry) => entry.definition.kind === "local-credential");

  return {
    register({ strategy, owner }) {
      if (strategy.kind === "local-credential") {
        const existing = localCredentialEntry();
        if (existing) {
          throw new Error(
            `Failed to register authentication strategy "${strategy.id}": plugin '${existing.ownerPluginId}' already registered the email and password strategy "${existing.id}"; only one strategy may have kind "local-credential".`,
          );
        }
      }
      strategies.register({ owner, definition: strategy });
    },
    list: () => strategies.list(),
    get: ({ id }) => strategies.get(id),
    ownedBy: ({ pluginId }) =>
      strategies.entriesOf({ pluginId }).map((entry) => entry.definition),
    ofKind: ({ kind }) => strategies.list().filter((s) => s.kind === kind),
    localCredential: () => localCredentialEntry()?.definition,
  };
}

/** What each kind must (and must not) declare. */
function assertKindContract({
  strategy,
}: {
  strategy: AuthStrategy<unknown>;
}): void {
  switch (strategy.kind) {
    case "local-credential": {
      // better-auth hard-codes the provider id of its password accounts, and an
      // account's provider id is its strategy's id.
      if (strategy.id !== PASSWORD_ACCOUNT_PROVIDER_ID) {
        throw new Error(
          `a "local-credential" strategy must have the id "${PASSWORD_ACCOUNT_PROVIDER_ID}" (better-auth's password account provider id)`,
        );
      }
      return;
    }
    case "oauth": {
      if (!strategy.oauth) {
        throw new Error('a "oauth" strategy must implement oauth({ config })');
      }
      return;
    }
    case "external": {
      if (!strategy.clientFlow) {
        throw new Error(
          'an "external" strategy must declare a clientFlow (how the browser starts the sign-in)',
        );
      }
      return;
    }
  }
}
