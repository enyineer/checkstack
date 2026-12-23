import type {
  ConnectionTestOutcome,
  RegistryDefinition,
  Text,
} from "@checkstack/common";
import type { AuthClientFlow, AuthStrategyKind } from "@checkstack/auth-common";

/**
 * A URL the admin must register at the identity provider (an OAuth callback,
 * a SAML assertion consumer service URL, ...). Derived from the same place the
 * strategy builds it for the real sign-in, so it never drifts.
 */
export interface AuthStrategySetupUrl {
  id: string;
  label: Text;
  url: string;
  /** What the identity provider calls it, or where to paste it. */
  description?: Text;
}

/** What the "Before you start" section of a sign-in method's setup page shows. */
export interface AuthStrategySetup {
  /** The URLs the admin registers at the identity provider. */
  urls: AuthStrategySetupUrl[];
  /**
   * Markdown instructions that replace the static `adminInstructions` when set,
   * for a text that needs the instance's own URLs.
   */
  instructions?: Text;
}

/**
 * The user fields a generic OAuth / OIDC strategy maps its provider's profile
 * to. Anything left out is read from the standard OIDC claims. The person's
 * identity is `accountSubject`, never part of this mapping.
 */
export interface AuthOAuthMappedProfile {
  name?: string;
  email?: string;
  image?: string;
  emailVerified?: boolean;
}

/**
 * A generic OAuth 2.0 / OIDC provider as better-auth's generic OAuth plugin is
 * configured with it. Built from the strategy's CURRENT (decrypted) config, so
 * a saved change takes effect on the next reload.
 */
export interface AuthGenericOAuthProvider {
  clientId: string;
  clientSecret?: string;
  /** OIDC discovery document URL; replaces the three endpoint URLs. */
  discoveryUrl?: string;
  authorizationUrl?: string;
  tokenUrl?: string;
  userInfoUrl?: string;
  scopes?: string[];
  /** PKCE; defaults to true (disable only for a provider that rejects it). */
  pkce?: boolean;
  /** Extra query parameters on the authorization request. */
  authorizationUrlParams?: Record<string, string>;
  /** Map the provider's raw profile to the user fields. */
  mapProfile?(args: {
    profile: Record<string, unknown>;
  }): AuthOAuthMappedProfile;
  /**
   * The stable id of the person at the provider (the account id). Defaults to
   * the OIDC `sub` claim (OIDC discovery) or `id`. Set it for a provider that
   * identifies people by another immutable field; it is never an email.
   */
  accountSubject?(args: { profile: Record<string, unknown> }): string | number;
}

/**
 * How better-auth talks to an OAuth 2.0 / OIDC identity provider. Declared by a
 * `kind: "oauth"` strategy. The `protocol` is static (the login page needs it
 * before any config is read):
 *
 * - `social`: one of better-auth's built-in providers (`github`, `google`,
 *   `microsoft`, ...). The strategy id MUST be the better-auth provider name
 *   (it is the account's provider id), so only a built-in strategy can use it;
 *   `options` builds the better-auth provider options from the config (default:
 *   the config itself).
 * - `generic`: ANY other provider. `describe` returns its endpoints (an OIDC
 *   discovery URL, or the three endpoint URLs) and the platform wires
 *   better-auth's generic OAuth plugin for it under the strategy id. No core
 *   edit and no better-auth release is needed to add a provider.
 */
export type AuthOAuthDefinition<Config = unknown> =
  | {
      protocol: "social";
      /** The better-auth provider options; defaults to the config itself. */
      options?(args: { config: Config }): Record<string, unknown>;
    }
  | {
      protocol: "generic";
      describe(args: { config: Config }): AuthGenericOAuthProvider;
    };

/**
 * A sign-in method (email and password, GitHub, LDAP, SAML, any OIDC provider).
 * It is a {@link RegistryDefinition}: `label`, `description`, `icon`, `order`,
 * `docsUrl`, `category`, `deprecated`, `stability`, `keywords` and the VERSIONED
 * `config` are the shared shape; what is below is specific to sign-in.
 *
 * The platform never branches on a strategy id. How a method is wired
 * (`kind`) and its behaviour flags (`defaultEnabled`, `supportsLinkIntent`,
 * `requiresManualRegistration`) are DECLARED here.
 *
 * `id` is persisted (config rows, `account.providerId`, identity-provider
 * callback URLs): once shipped it never changes. A new strategy's id must be
 * qualified by the contributing plugin (`<pluginId>.<local>`); only the four
 * built-in ids that predate the qualified-id rule (`credential`, `github`,
 * `ldap`, `saml`) stay as they are, registered by their own plugins.
 */
export interface AuthStrategy<
  Config = unknown,
> extends RegistryDefinition<Config> {
  /** How the platform wires the method; see `AuthStrategyKind`. */
  kind: AuthStrategyKind;

  /**
   * Whether people explicitly register with this method on a sign-up form
   * (`true`), or are created on first sign-in (`false`). Defaults to
   * `kind === "local-credential"`.
   */
  requiresManualRegistration?: boolean;

  /**
   * Whether the method is enabled on a fresh install (no stored choice yet).
   * Defaults to `false`; the email and password method declares `true`.
   */
  defaultEnabled?: boolean;

  /**
   * Whether a signed-in user can connect this method to their account
   * ("Connect" under Settings > Profile > Sign-in methods). A `redirect` flow
   * then receives `?linkIntent=<token>` and a `form` flow a `linkIntent` body
   * field; the strategy must pass it to `upsertExternalUser` and must not
   * create a session when one is present. An `oauth` method always supports
   * Connect (better-auth links the account); a `local-credential` method never
   * does. Only meaningful for `kind: "external"`.
   */
  supportsLinkIntent?: boolean;

  /**
   * Required for `kind: "oauth"`: describes the provider to better-auth. See
   * {@link AuthOAuthDefinition}.
   */
  oauth?: AuthOAuthDefinition<Config>;

  /**
   * Required for `kind: "external"`: how the browser starts a sign-in. A
   * `local-credential` method has none (the login page renders its own form)
   * and an `oauth` method's flow is derived from `oauth`.
   */
  clientFlow?: AuthClientFlow<Text>;

  /**
   * Markdown instructions shown when admins configure the strategy, on the
   * setup page before the configuration form. Use `setup` for a text that needs
   * the instance's own URLs.
   */
  adminInstructions?: Text;

  /**
   * The URLs the admin registers at the identity provider (and instructions
   * that need them), for the "Before you start" section of the setup page.
   * `baseUrl` is the public base URL of this instance (`BASE_URL`).
   */
  setup?(args: {
    baseUrl: string;
  }): AuthStrategySetup | Promise<AuthStrategySetup>;

  /**
   * Check a DRAFT configuration against the real system without saving it
   * (connect to the directory, read the IdP metadata, ...). The config is
   * already validated and has its stored secrets filled in. Resolve with
   * `ok: false` (a transport or handshake failure: the server cannot be reached,
   * the credentials are rejected, the metadata cannot be read); do not throw for
   * an expected failure. Omit for a strategy with nothing to check: the sign-in
   * method setup page then shows no Test section.
   */
  testConnection?(args: {
    config: Config;
    signal?: AbortSignal;
  }): Promise<ConnectionTestOutcome>;

  /**
   * Called after an admin saved the method (its config or its enabled flag), on
   * the pod that handled the save, so a strategy holding a client (a directory
   * connection pool, a metadata cache) can drop it. Every pod rebuilds from the
   * stored config on its own reload; this is not a cluster broadcast.
   */
  onConfigChanged?(args: {
    config: Config | undefined;
    enabled: boolean;
  }): void | Promise<void>;

  /**
   * Called when the strategy leaves the registry (its plugin was uninstalled):
   * close pools and drop caches. Errors are logged, never rethrown.
   */
  dispose?(): void | Promise<void>;
}

/**
 * The legacy, unqualified strategy ids that predate the qualified-id rule,
 * each with the only plugin allowed to register it. Their ids are persisted
 * (config rows, `account.providerId`) and registered at identity providers
 * (`/api/auth/callback/github`), so they cannot change. Every other strategy id
 * must be qualified by its plugin.
 */
export const LEGACY_AUTH_STRATEGY_OWNERS: Readonly<Record<string, string>> = {
  credential: "auth-credential",
  github: "auth-github",
  ldap: "auth-ldap",
  saml: "auth-saml",
};
