import { z } from "zod";
import type { MigrationChain } from "./config-versioning";
import type { IconName } from "@checkstack/common";

/**
 * Migration chain for auth strategy configurations: a typed
 * `migrationChain<V1>()` that must end in the strategy's `Config`.
 */
export type AuthStrategyMigrationChain<T> = MigrationChain<T>;

/**
 * The outcome of a strategy's connection test. `ok: false` is a transport or
 * handshake failure (the server cannot be reached, the credentials are
 * rejected, the metadata cannot be read). The auth router adds `durationMs`.
 */
export interface AuthStrategyTestResult {
  ok: boolean;
  /** One plain sentence for the admin. */
  message: string;
  /** Technical detail (shown collapsed): the underlying error, the checked values. */
  details?: string;
}

/**
 * A URL the admin must register at the identity provider (an OAuth callback,
 * a SAML assertion consumer service URL, ...). Derived from the same place the
 * strategy builds it for the real sign-in, so it never drifts.
 */
export interface AuthStrategySetupUrl {
  id: string;
  label: string;
  url: string;
  /** What the identity provider calls it, or where to paste it. */
  description?: string;
}

/**
 * Defines an authentication strategy for better-auth integration.
 * Strategies provide configuration schemas for OAuth providers and other auth methods.
 */
export interface AuthStrategy<Config = unknown> {
  /** Unique identifier for the strategy (e.g., "github", "google") */
  id: string;

  /** Display name shown in UI */
  displayName: string;

  /** Optional description of the strategy */
  description?: string;

  /**
   * Icon name in PascalCase. A lucide icon (e.g. 'Mail') or a vendored brand
   * icon (e.g. 'Github') - see `IconName` / `DynamicIcon`.
   */
  icon?: IconName;

  /** Current version of the configuration schema */
  configVersion: number;

  /** Zod validation schema for the strategy-specific config */
  configSchema: z.ZodType<Config>;

  /** Optional migrations for backward compatibility */
  migrations?: AuthStrategyMigrationChain<Config>;

  /**
   * Whether this strategy requires manual user registration via a signup form.
   * - `true` for strategies like credentials where users explicitly register
   * - `false` for strategies like social providers or LDAP where users are auto-registered on first login
   */
  requiresManualRegistration: boolean;

  /**
   * Markdown instructions shown when admins configure the strategy settings.
   * Displayed on the setup page before the configuration form.
   */
  adminInstructions?: string;

  /**
   * Defines how the frontend should interact with this strategy during login.
   * If not provided, it defaults to 'oauth' for non-credential strategies.
   */
  clientFlow?: AuthClientFlow;

  /**
   * Check a DRAFT configuration against the real system without saving it
   * (connect to the directory, read the IdP metadata, ...). The config is
   * already validated and has its stored secrets filled in. Resolve with
   * `ok: false` for a transport or handshake failure; do not throw for an
   * expected failure. Omit for a strategy with nothing to check: the sign-in
   * method setup page then shows no Test section.
   */
  // Method syntax (bivariant), so an `AuthStrategy<Config>` registers as `AuthStrategy<unknown>`.
  test?(args: { config: Config }): Promise<AuthStrategyTestResult>;

  /**
   * The URLs the admin registers at the identity provider, for the "Before you
   * start" section of the setup page. `baseUrl` is the public base URL of this
   * instance (`BASE_URL`).
   */
  setupUrls?(args: { baseUrl: string }): AuthStrategySetupUrl[];

  /**
   * Whether a signed-in user can connect this strategy to their account
   * ("Connect" under Settings > Profile > Sign-in methods). A `redirect` flow
   * then receives `?linkIntent=<token>` and a `form` flow a `linkIntent` body
   * field; the strategy must pass it to `upsertExternalUser` and must not
   * create a session when one is present. OAuth (better-auth social) strategies
   * always support Connect; leave this unset for strategies that ignore the
   * intent.
   */
  supportsLinkIntent?: boolean;
}

/**
 * Defines the interaction pattern for the frontend during login.
 */
export type AuthClientFlow =
  | { type: "oauth" } // Standard Better-Auth social flow
  | { type: "redirect"; target: string } // Redirects user to a custom URL
  | {
      type: "form";
      target: string;
      fields: Array<{
        name: string;
        label: string;
        type: "text" | "password";
        placeholder?: string;
      }>;
    } // Custom credential collection form
  | { type: "credential" }; // Native internal credential flow (internal only)

/**
 * Registry for authentication strategies.
 * Allows plugins to register custom auth strategies.
 */
export interface AuthStrategyRegistry {
  register(strategy: AuthStrategy<unknown>): void;
  getStrategy(id: string): AuthStrategy<unknown> | undefined;
  getStrategies(): AuthStrategy<unknown>[];
}
