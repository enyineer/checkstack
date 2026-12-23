import type {
  AuthGenericOAuthProvider,
  AuthStrategy,
} from "@checkstack/auth-backend-api";
import { isBuiltInOAuthProvider } from "@checkstack/auth-backend-api/host";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { extractErrorMessage, resolveText } from "@checkstack/common";

/** An enabled OAuth strategy and its current (decrypted) config. */
export interface EnabledOAuthStrategy {
  strategy: AuthStrategy<unknown>;
  config: unknown;
}

/** What `buildOAuthProviders` wires into the better-auth instance. */
export interface BuiltOAuthProviders {
  /** better-auth's built-in social providers, keyed by strategy id. */
  socialProviders: Record<string, unknown>;
  /** Plugin-described providers for better-auth's generic OAuth plugin. */
  genericProviders: GenericOAuthConfig[];
  /** Strategies that could not be wired, with why (logged by the caller). */
  skipped: { id: string; reason: string }[];
}

type SocialFactory = (options: unknown) => unknown;

function genericConfigOf({
  strategy,
  provider,
}: {
  strategy: AuthStrategy<unknown>;
  provider: AuthGenericOAuthProvider;
}): GenericOAuthConfig {
  const { mapProfile, accountSubject } = provider;
  return {
    providerId: strategy.id,
    name: resolveText(strategy.label),
    clientId: provider.clientId,
    ...(provider.clientSecret === undefined
      ? {}
      : { clientSecret: provider.clientSecret }),
    ...(provider.discoveryUrl === undefined
      ? {}
      : { discoveryUrl: provider.discoveryUrl }),
    ...(provider.authorizationUrl === undefined
      ? {}
      : { authorizationUrl: provider.authorizationUrl }),
    ...(provider.tokenUrl === undefined ? {} : { tokenUrl: provider.tokenUrl }),
    ...(provider.userInfoUrl === undefined
      ? {}
      : { userInfoUrl: provider.userInfoUrl }),
    ...(provider.scopes === undefined ? {} : { scopes: provider.scopes }),
    ...(provider.pkce === undefined ? {} : { pkce: provider.pkce }),
    ...(provider.authorizationUrlParams === undefined
      ? {}
      : { authorizationUrlParams: provider.authorizationUrlParams }),
    ...(mapProfile === undefined
      ? {}
      : {
          mapProfileToUser: (profile: Record<string, unknown>) => ({
            ...mapProfile({ profile }),
          }),
        }),
    ...(accountSubject === undefined
      ? {}
      : {
          accountSubject: ({ profile }: { profile: Record<string, unknown> }) =>
            accountSubject({ profile }),
        }),
  };
}

/**
 * Turn the enabled `kind: "oauth"` strategies into better-auth providers.
 * A built-in provider uses better-auth's own factory named by the strategy id;
 * every other strategy describes its provider itself, so a provider
 * better-auth does not ship needs no core edit. A strategy that cannot be wired
 * is reported in `skipped`, never silently dropped.
 */
export function buildOAuthProviders({
  strategies,
  socialFactories,
}: {
  strategies: readonly EnabledOAuthStrategy[];
  socialFactories: Record<string, unknown>;
}): BuiltOAuthProviders {
  const result: BuiltOAuthProviders = {
    socialProviders: {},
    genericProviders: [],
    skipped: [],
  };
  for (const { strategy, config } of strategies) {
    const definition = strategy.oauth;
    if (!definition) {
      result.skipped.push({
        id: strategy.id,
        reason: 'kind "oauth" without an oauth definition',
      });
      continue;
    }
    try {
      if (isBuiltInOAuthProvider({ definition })) {
        const factory = socialFactories[strategy.id];
        if (typeof factory !== "function") {
          result.skipped.push({
            id: strategy.id,
            reason: `"${strategy.id}" is not a better-auth built-in provider; describe it with protocol "generic"`,
          });
          continue;
        }
        result.socialProviders[strategy.id] = (factory as SocialFactory)(
          config,
        );
      } else {
        result.genericProviders.push(
          genericConfigOf({
            strategy,
            provider: definition.describe({ config }),
          }),
        );
      }
    } catch (error) {
      result.skipped.push({
        id: strategy.id,
        reason: extractErrorMessage(error),
      });
    }
  }
  return result;
}
