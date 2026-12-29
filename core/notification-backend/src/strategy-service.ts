/**
 * Strategy Service
 *
 * Manages notification strategy configuration (admin) and user preferences (per-user).
 * Uses ConfigService for automatic secret encryption on OAuth tokens.
 */

import { z } from "zod";
import {
  type ConfigService,
  type ConfigView,
  healStoredConfigs,
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
} from "@checkstack/backend-api";
import {
  configBoolean,
  configString,
  type Logger,
  migrationChain,
  secret,
  Versioned,
} from "@checkstack/common";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import type * as schema from "./schema";

// Config ID patterns (module-level for lint compliance)
const strategyConfigId = (strategyId: string): string =>
  `strategy.${strategyId}.config`;
const strategyLayoutConfigId = (strategyId: string): string =>
  `strategy.${strategyId}.layoutConfig`;
const strategyMetaId = (strategyId: string): string =>
  `strategy.${strategyId}.meta`;
const userPreferenceId = (userId: string, strategyId: string): string =>
  `user-pref.${userId}.${strategyId}`;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// User Preference Schema (with secret-branded tokens)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Schema for user notification preferences stored via ConfigService.
 * Tokens are marked with x-secret for automatic encryption.
 */
export const UserPreferenceConfigSchema = z.object({
  /** Whether user has enabled this channel */
  enabled: configBoolean({}).default(true),
  /** User's strategy-specific config (validated via strategy.userConfig) */
  userConfig: z.record(z.string(), z.unknown()).optional(),
  /** External user ID from OAuth linking (e.g., Slack user ID) */
  externalId: configString({}).optional(),
  /** Encrypted access token for OAuth strategies */
  accessToken: secret()
    .describe("Access token")
    .optional(),
  /** Encrypted refresh token for OAuth strategies */
  refreshToken: secret()
    .describe("Refresh token")
    .optional(),
  /** Token expiration timestamp (ISO string) */
  tokenExpiresAt: configString({}).optional(),
  /** When the external account was linked (ISO string) */
  linkedAt: configString({}).optional(),
});

export type UserPreferenceConfig = z.infer<typeof UserPreferenceConfigSchema>;

/**
 * Whether the person linked an outside account that can be delivered to. A link
 * stored without an external id reaches nobody and has to be made again.
 */
export function isAccountLinked({
  preference,
}: {
  preference: Pick<UserPreferenceConfig, "externalId" | "linkedAt"> | undefined;
}): boolean {
  return Boolean(preference?.linkedAt && preference.externalId?.trim());
}

const USER_PREFERENCE_VERSION = 1;

/**
 * Migration chain for user-preference records. Empty today (`version: 1`), but
 * threaded through every {@link ConfigService.get}/`getRedacted` read so a
 * future reshape only needs to append a step here instead of touching every
 * call site. Omitting the argument would silently drop the migrate-then-validate
 * capability and leave reads validate-only.
 */
const USER_PREFERENCE_MIGRATIONS = migrationChain<
  z.input<typeof UserPreferenceConfigSchema>
>();

const userPreferenceConfig = new Versioned({
  version: USER_PREFERENCE_VERSION,
  schema: UserPreferenceConfigSchema,
  migrations: USER_PREFERENCE_MIGRATIONS,
});

const strategyPreferenceConfigs = new WeakMap<
  z.ZodTypeAny,
  Versioned<UserPreferenceConfig>
>();

/**
 * The preference record of ONE strategy: `userConfig` also carries the
 * strategy's own schema, so the config store sees its secrets (a personal app
 * token, a signing secret) and encrypts and redacts them like any other. The
 * open record comes first in the union: the store never rejects a stored blob,
 * which `resolveStrategyUserConfig` migrates and validates before a send.
 */
function preferenceConfigFor(
  userConfigSchema: z.ZodTypeAny | undefined
): Versioned<UserPreferenceConfig> {
  if (!userConfigSchema) return userPreferenceConfig;
  const known = strategyPreferenceConfigs.get(userConfigSchema);
  if (known) return known;
  const versioned = new Versioned<UserPreferenceConfig>({
    version: USER_PREFERENCE_VERSION,
    schema: UserPreferenceConfigSchema.extend({
      userConfig: z
        .union([z.record(z.string(), z.unknown()), userConfigSchema])
        .optional(),
    }) as unknown as z.ZodType<UserPreferenceConfig>,
    migrations: USER_PREFERENCE_MIGRATIONS,
  });
  strategyPreferenceConfigs.set(userConfigSchema, versioned);
  return versioned;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Strategy Config Schema (admin settings)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Meta-config for strategy enabled state (follows auth strategy pattern).
 */
export const StrategyMetaConfigSchema = z.object({
  enabled: z.boolean().default(false),
});

export type StrategyMetaConfig = z.infer<typeof StrategyMetaConfigSchema>;

const STRATEGY_META_VERSION = 1;

/**
 * Migration chain for strategy meta-config records. Empty today (`version: 1`),
 * threaded through the read so future reshapes migrate-then-validate. See
 * {@link USER_PREFERENCE_MIGRATIONS}.
 */
const STRATEGY_META_MIGRATIONS = migrationChain<
  z.input<typeof StrategyMetaConfigSchema>
>();

const strategyMetaConfig = new Versioned({
  version: STRATEGY_META_VERSION,
  schema: StrategyMetaConfigSchema,
  migrations: STRATEGY_META_MIGRATIONS,
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Service Interface
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface StrategyServiceDeps {
  db: SafeDatabase<typeof schema>;
  configService: ConfigService;
  /** Knows which fields of a strategy's personal settings are secret. */
  strategyRegistry: Pick<
    NotificationStrategyRegistry,
    "getStrategy" | "getStrategies"
  >;
}

/**
 * The stored admin config, or, when nothing is stored, the defaults. Strategies
 * whose admin config is empty or fully defaulted (e.g. Discord, where each
 * user brings their own webhook) never get an admin save, so "no required
 * fields" counts as configured.
 */
export function configOrDefaults<T>({
  schema,
  stored,
}: {
  schema: Versioned<T>;
  stored: T | undefined;
}): T | undefined {
  if (stored !== undefined) return stored;
  const defaults = schema.safeValidate({});
  return defaults.success ? defaults.data : undefined;
}

/**
 * The parts of a (registered) strategy the admin-config accessors need. The
 * config type is inferred from the strategy's own `config` schema, never
 * chosen by the caller.
 */
export interface StrategyConfigRef<TConfig> {
  qualifiedId: string;
  config: Versioned<TConfig>;
}

/** The parts of a strategy the layout-config accessors need (see {@link StrategyConfigRef}). */
export interface StrategyLayoutRef<TLayoutConfig> {
  qualifiedId: string;
  layoutConfig?: Versioned<TLayoutConfig>;
}

/** The parts of a strategy {@link StrategyService.getStrategySettings} reads. */
export interface StrategySettingsRef {
  qualifiedId: string;
  config: Versioned<unknown>;
  layoutConfig?: Versioned<unknown>;
}

/** What is stored for one strategy: enabled flag, admin settings, layout. */
export interface StrategySettings {
  meta: StrategyMetaConfig;
  /** The stored admin settings (decrypted); `undefined` when nothing is saved. */
  config: unknown;
  /** The stored layout settings (decrypted); `undefined` when none are saved. */
  layoutConfig: unknown;
  /**
   * Something stored for this strategy cannot be read (a secret of another
   * encryption key, a value that no longer validates): it cannot deliver until
   * an administrator saves its settings again.
   */
  unreadable: boolean;
}

export interface StrategyService {
  // ─────────────────────────────────────────────────────────────────────────
  // Admin Strategy Management
  // ─────────────────────────────────────────────────────────────────────────

  /** Get meta-config (enabled state) for a strategy */
  getStrategyMeta(strategyId: string): Promise<StrategyMetaConfig>;

  /**
   * The meta-config of several strategies in ONE read. Every id is in the
   * result; a strategy that was never saved is disabled.
   */
  getStrategyMetas(args: {
    strategyIds: ReadonlyArray<string>;
  }): Promise<Map<string, StrategyMetaConfig>>;

  /**
   * Everything stored for a list of strategies (enabled flag, admin settings,
   * layout settings) in ONE read, instead of three per strategy. Every
   * strategy is in the result; one whose settings cannot be read is marked
   * `unreadable` and does not stop the others.
   */
  getStrategySettings(args: {
    strategies: ReadonlyArray<StrategySettingsRef>;
  }): Promise<Map<string, StrategySettings>>;

  /** Update meta-config (enabled state) for a strategy */
  setStrategyMeta(strategyId: string, meta: StrategyMetaConfig): Promise<void>;

  /**
   * Get strategy config, migrated and parsed through the strategy's own
   * `config` schema (the type is inferred from it). A strategy whose config is
   * empty or fully defaulted counts as configured even when never saved.
   */
  getStrategyConfig<TConfig>(args: {
    strategy: StrategyConfigRef<TConfig>;
  }): Promise<TConfig | undefined>;

  /** Get strategy config redacted (for frontend - secrets stripped) */
  getStrategyConfigRedacted<TConfig>(args: {
    strategy: StrategyConfigRef<TConfig>;
  }): Promise<Partial<TConfig> | undefined>;

  /**
   * The secret fields of the stored admin config that hold a value (none when
   * nothing is saved): what an edit form may call "stored".
   */
  getStoredStrategySecretFields<TConfig>(args: {
    strategy: StrategyConfigRef<TConfig>;
  }): Promise<string[]>;

  /** Set strategy config (stored via ConfigService, typed by the strategy's schema) */
  setStrategyConfig<TConfig>(args: {
    strategy: StrategyConfigRef<TConfig>;
    config: TConfig;
  }): Promise<void>;

  /** Get layout config (parsed via the strategy's layoutConfig schema) */
  getLayoutConfig<TLayoutConfig>(args: {
    strategy: StrategyLayoutRef<TLayoutConfig>;
  }): Promise<TLayoutConfig | undefined>;

  /** Get layout config redacted (for frontend - secrets stripped) */
  getLayoutConfigRedacted<TLayoutConfig>(args: {
    strategy: StrategyLayoutRef<TLayoutConfig>;
  }): Promise<Partial<TLayoutConfig> | undefined>;

  /** Set layout config; throws when the strategy has no layout config. */
  setLayoutConfig<TLayoutConfig>(args: {
    strategy: StrategyLayoutRef<TLayoutConfig>;
    config: TLayoutConfig;
  }): Promise<void>;

  // ─────────────────────────────────────────────────────────────────────────
  // User Preferences
  // ─────────────────────────────────────────────────────────────────────────

  /** Get user's preference for a specific strategy (internal use - includes decrypted tokens) */
  getUserPreference(
    userId: string,
    strategyId: string
  ): Promise<UserPreferenceConfig | undefined>;

  /** Set/update user's preference for a specific strategy */
  setUserPreference(
    userId: string,
    strategyId: string,
    preference: Partial<UserPreferenceConfig>
  ): Promise<void>;

  /**
   * A user's personal settings of one strategy for the browser: without their
   * secrets, plus the list of those that are stored. Nothing is returned for a
   * strategy that is not installed (nobody knows which fields are secret).
   */
  viewUserConfig(args: {
    strategyId: string;
    userConfig: Record<string, unknown> | undefined;
  }): ConfigView | undefined;

  /**
   * Boot step: read every stored strategy config and personal preference once,
   * so a secret an older release stored in the clear is encrypted without a
   * save (see `healStoredConfigs`).
   */
  healStoredConfigs(args: {
    advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
    logger: Pick<Logger, "debug">;
  }): Promise<void>;

  /**
   * A user's preferences for several strategies in ONE read (includes
   * decrypted tokens - internal use). A strategy without a saved preference is
   * absent from the result. One that cannot be read fails the call, unless
   * `onUnreadable` is there to be told about it.
   */
  getUserPreferences(args: {
    userId: string;
    strategyIds: ReadonlyArray<string>;
    onUnreadable?: (args: { strategyId: string; error: unknown }) => void;
  }): Promise<Map<string, UserPreferenceConfig>>;

  /** Delete all preferences for a user (for cleanup on user deletion) */
  deleteUserPreferences(userId: string): Promise<void>;

  /** Every user's stored preference for one strategy (identity import). */
  listUserPreferencesForStrategy(strategyId: string): Promise<
    Array<{ userId: string; preference: UserPreferenceConfig }>
  >;

  // ─────────────────────────────────────────────────────────────────────────
  // OAuth Token Storage
  // ─────────────────────────────────────────────────────────────────────────

  /** Store OAuth tokens for a user+strategy (encrypted via ConfigService) */
  storeOAuthTokens(params: {
    userId: string;
    strategyId: string;
    externalId: string;
    accessToken: string;
    refreshToken?: string;
    expiresAt?: Date;
  }): Promise<void>;

  /** Clear OAuth tokens for a user+strategy */
  clearOAuthTokens(userId: string, strategyId: string): Promise<void>;

  /** Get decrypted OAuth tokens for sending notifications */
  getOAuthTokens(
    userId: string,
    strategyId: string
  ): Promise<
    | {
        externalId: string;
        accessToken: string;
        refreshToken?: string;
        expiresAt?: Date;
      }
    | undefined
  >;

  // ─────────────────────────────────────────────────────────────────────────
  // Strategy Cleanup (for strategy removal/unregistration)
  // ─────────────────────────────────────────────────────────────────────────

  /** Delete admin config for a specific strategy */
  deleteStrategyConfig(strategyId: string): Promise<void>;

  /** Delete all configs (meta + config) for a strategy - used when unregistering */
  deleteAllStrategyConfigs(strategyId: string): Promise<void>;

  /** Delete all user preferences for a specific strategy - used when removing strategy */
  deleteAllUserPreferencesForStrategy(strategyId: string): Promise<void>;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Service Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Creates a StrategyService instance.
 */
export function createStrategyService(
  deps: StrategyServiceDeps
): StrategyService {
  const { configService, strategyRegistry } = deps;
  const userConfigSchemaOf = (strategyId: string) =>
    strategyRegistry.getStrategy({ qualifiedId: strategyId })?.userConfig?.schema;
  const preferenceConfig = (strategyId: string) =>
    preferenceConfigFor(userConfigSchemaOf(strategyId));

  return {
    // ─────────────────────────────────────────────────────────────────────────
    // Admin Strategy Management
    // ─────────────────────────────────────────────────────────────────────────

    async getStrategyMeta(strategyId: string): Promise<StrategyMetaConfig> {
      const meta = await configService.get({ id: strategyMetaId(strategyId), config: strategyMetaConfig });
      return meta ?? { enabled: false };
    },

    async getStrategyMetas({ strategyIds }) {
      if (strategyIds.length === 0) return new Map();
      const stored = await configService.getMany({
        entries: strategyIds.map((strategyId) => ({
          id: strategyMetaId(strategyId),
          config: strategyMetaConfig,
        })),
        // It counts as switched off; `getStrategySettings` reports it.
        onUnreadable: () => {},
      });
      return new Map(
        strategyIds.map((strategyId) => [
          strategyId,
          stored.get(strategyMetaId(strategyId)) ?? { enabled: false },
        ]),
      );
    },

    async getStrategySettings({ strategies }) {
      if (strategies.length === 0) return new Map();
      const unreadable = new Set<string>();
      const stored = await configService.getMany<unknown>({
        onUnreadable: ({ id }) => {
          unreadable.add(id);
        },
        entries: strategies.flatMap((strategy) => [
          { id: strategyMetaId(strategy.qualifiedId), config: strategyMetaConfig },
          { id: strategyConfigId(strategy.qualifiedId), config: strategy.config },
          ...(strategy.layoutConfig
            ? [
                {
                  id: strategyLayoutConfigId(strategy.qualifiedId),
                  config: strategy.layoutConfig,
                },
              ]
            : []),
        ]),
      });
      return new Map(
        strategies.map((strategy) => {
          const meta = strategyMetaConfig.safeValidate(
            stored.get(strategyMetaId(strategy.qualifiedId)),
          );
          return [
            strategy.qualifiedId,
            {
              meta: meta.success ? meta.data : { enabled: false },
              config: stored.get(strategyConfigId(strategy.qualifiedId)),
              layoutConfig: stored.get(strategyLayoutConfigId(strategy.qualifiedId)),
              unreadable: [
                strategyMetaId(strategy.qualifiedId),
                strategyConfigId(strategy.qualifiedId),
                strategyLayoutConfigId(strategy.qualifiedId),
              ].some((id) => unreadable.has(id)),
            },
          ];
        }),
      );
    },

    async setStrategyMeta(
      strategyId: string,
      meta: StrategyMetaConfig
    ): Promise<void> {
      await configService.set({ id: strategyMetaId(strategyId), config: strategyMetaConfig, data: meta });
    },

    async getStrategyConfig({ strategy }) {
      const versioned = strategy.config;
      const config = await configService.get({
        id: strategyConfigId(strategy.qualifiedId),
        config: versioned,
      });
      return configOrDefaults({ schema: versioned, stored: config });
    },

    async getStrategyConfigRedacted({ strategy }) {
      return configService.getRedacted({
        id: strategyConfigId(strategy.qualifiedId),
        config: strategy.config,
      });
    },

    async getStoredStrategySecretFields({ strategy }) {
      const stored = await configService.get({
        id: strategyConfigId(strategy.qualifiedId),
        config: strategy.config,
      });
      return storedSecretFieldsOf({
        schema: strategy.config.schema,
        data: stored as Record<string, unknown> | undefined,
      });
    },

    async setStrategyConfig({ strategy, config }) {
      await configService.set({
        id: strategyConfigId(strategy.qualifiedId),
        config: strategy.config,
        data: config,
      });
    },

    async getLayoutConfig({ strategy }) {
      if (!strategy.layoutConfig) return;
      return configService.get({
        id: strategyLayoutConfigId(strategy.qualifiedId),
        config: strategy.layoutConfig,
      });
    },

    async getLayoutConfigRedacted({ strategy }) {
      if (!strategy.layoutConfig) return;
      return configService.getRedacted({
        id: strategyLayoutConfigId(strategy.qualifiedId),
        config: strategy.layoutConfig,
      });
    },

    async setLayoutConfig({ strategy, config }) {
      if (!strategy.layoutConfig) {
        throw new Error(
          `Strategy ${strategy.qualifiedId} does not support layout configuration`
        );
      }
      await configService.set({
        id: strategyLayoutConfigId(strategy.qualifiedId),
        config: strategy.layoutConfig,
        data: config,
      });
    },

    // ─────────────────────────────────────────────────────────────────────────
    // User Preferences
    // ─────────────────────────────────────────────────────────────────────────

    async getUserPreference(
      userId: string,
      strategyId: string
    ): Promise<UserPreferenceConfig | undefined> {
      return configService.get({
        id: userPreferenceId(userId, strategyId),
        config: preferenceConfig(strategyId),
      });
    },

    async setUserPreference(
      userId: string,
      strategyId: string,
      preference: Partial<UserPreferenceConfig>
    ): Promise<void> {
      const existing = await this.getUserPreference(userId, strategyId);
      const merged: UserPreferenceConfig = {
        enabled: true,
        ...existing,
        ...preference,
      };
      const userConfigSchema = userConfigSchemaOf(strategyId);
      if (userConfigSchema && preference.userConfig) {
        // The browser only ever saw the redacted settings.
        merged.userConfig = mergeConfigSecrets({
          schema: userConfigSchema,
          incoming: preference.userConfig,
          stored: existing?.userConfig,
        });
      }

      await configService.set({
        id: userPreferenceId(userId, strategyId),
        config: preferenceConfig(strategyId),
        data: merged,
        // Complete: an access token set to `undefined` (unlink) is removed.
        complete: true,
      });
    },

    async getUserPreferences({ userId, strategyIds, onUnreadable }) {
      if (strategyIds.length === 0) return new Map();
      const strategyOf = new Map(
        strategyIds.map((strategyId) => [userPreferenceId(userId, strategyId), strategyId]),
      );
      const stored = await configService.getMany({
        ...(onUnreadable
          ? {
              onUnreadable: ({ id, error }: { id: string; error: unknown }) => {
                const strategyId = strategyOf.get(id);
                if (strategyId !== undefined) onUnreadable({ strategyId, error });
              },
            }
          : {}),
        entries: strategyIds.map((strategyId) => ({
          id: userPreferenceId(userId, strategyId),
          config: preferenceConfig(strategyId),
        })),
      });
      const preferences = new Map<string, UserPreferenceConfig>();
      for (const strategyId of strategyIds) {
        const preference = stored.get(userPreferenceId(userId, strategyId));
        if (preference) preferences.set(strategyId, preference);
      }
      return preferences;
    },

    viewUserConfig({ strategyId, userConfig }) {
      if (userConfig === undefined) return;
      const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
      if (!strategy) return;
      const schema = strategy.userConfig?.schema;
      if (!schema) return { config: userConfig, storedSecretFields: [] };
      return {
        config: redactConfigSecrets({ schema, data: userConfig }),
        storedSecretFields: storedSecretFieldsOf({ schema, data: userConfig }),
      };
    },

    async healStoredConfigs({ advisoryLock, logger }) {
      const strategies = strategyRegistry.getStrategies();
      const personal = new Map(
        strategies
          .filter((strategy) => strategy.userConfig !== undefined)
          .map((strategy) => [strategy.qualifiedId, preferenceConfig(strategy.qualifiedId)]),
      );
      const ids = await configService.list();
      await healStoredConfigs({
        owner: "notification",
        configService,
        advisoryLock,
        logger,
        configs: [
          ...strategies.map((strategy) => ({
            id: strategyConfigId(strategy.qualifiedId),
            config: strategy.config,
          })),
          ...strategies.flatMap((strategy) =>
            strategy.layoutConfig
              ? [
                  {
                    id: strategyLayoutConfigId(strategy.qualifiedId),
                    config: strategy.layoutConfig,
                  },
                ]
              : [],
          ),
          // `user-pref.<userId>.<strategyId>`; a user id holds no dot.
          ...ids.flatMap((id) => {
            const strategyId = /^user-pref\.[^.]+\.(.+)$/.exec(id)?.[1];
            const config = strategyId ? personal.get(strategyId) : undefined;
            return config ? [{ id, config }] : [];
          }),
        ],
      });
    },

    async deleteUserPreferences(userId: string): Promise<void> {
      const allIds = await configService.list();
      const prefix = `user-pref.${userId}.`;
      const userPrefIds = allIds.filter((id) => id.startsWith(prefix));

      for (const id of userPrefIds) {
        await configService.delete({ id: id });
      }
      // Note: Legacy userNotificationPreferences table is deprecated
      // Cleanup of that table can be done as a separate migration task
    },

    // ─────────────────────────────────────────────────────────────────────────
    // OAuth Token Storage
    // ─────────────────────────────────────────────────────────────────────────

    async storeOAuthTokens(params: {
      userId: string;
      strategyId: string;
      externalId: string;
      accessToken: string;
      refreshToken?: string;
      expiresAt?: Date;
    }): Promise<void> {
      await this.setUserPreference(params.userId, params.strategyId, {
        enabled: true,
        externalId: params.externalId,
        accessToken: params.accessToken,
        refreshToken: params.refreshToken,
        tokenExpiresAt: params.expiresAt?.toISOString(),
        linkedAt: new Date().toISOString(),
      });
    },

    async clearOAuthTokens(userId: string, strategyId: string): Promise<void> {
      const existing = await this.getUserPreference(userId, strategyId);
      if (existing) {
        await this.setUserPreference(userId, strategyId, {
          ...existing,
          externalId: undefined,
          accessToken: undefined,
          refreshToken: undefined,
          tokenExpiresAt: undefined,
          linkedAt: undefined,
        });
      }
    },

    async getOAuthTokens(
      userId: string,
      strategyId: string
    ): Promise<
      | {
          externalId: string;
          accessToken: string;
          refreshToken?: string;
          expiresAt?: Date;
        }
      | undefined
    > {
      const pref = await this.getUserPreference(userId, strategyId);
      if (!pref?.externalId || !pref?.accessToken) {
        return undefined;
      }

      return {
        externalId: pref.externalId,
        accessToken: pref.accessToken,
        refreshToken: pref.refreshToken,
        expiresAt: pref.tokenExpiresAt
          ? new Date(pref.tokenExpiresAt)
          : undefined,
      };
    },

    // ─────────────────────────────────────────────────────────────────────────
    // Strategy Cleanup (for strategy removal/unregistration)
    // ─────────────────────────────────────────────────────────────────────────

    async deleteStrategyConfig(strategyId: string): Promise<void> {
      await configService.delete({ id: strategyConfigId(strategyId) });
    },

    async deleteAllStrategyConfigs(strategyId: string): Promise<void> {
      // Delete meta-config (enabled state)
      await configService.delete({ id: strategyMetaId(strategyId) });
      // Delete strategy config
      await configService.delete({ id: strategyConfigId(strategyId) });
    },

    async listUserPreferencesForStrategy(strategyId: string) {
      const allIds = await configService.list();
      const prefix = "user-pref.";
      const suffix = `.${strategyId}`;
      const results: Array<{ userId: string; preference: UserPreferenceConfig }> = [];
      for (const id of allIds) {
        if (!id.startsWith(prefix) || !id.endsWith(suffix)) continue;
        const userId = id.slice(prefix.length, id.length - suffix.length);
        if (userId.length === 0 || userId.includes(".")) continue;
        const preference = await configService.get({
          id,
          config: preferenceConfig(strategyId),
        });
        if (preference) results.push({ userId, preference });
      }
      return results;
    },

    async deleteAllUserPreferencesForStrategy(
      strategyId: string
    ): Promise<void> {
      const allIds = await configService.list();
      // User preference IDs are: user-pref.{userId}.{strategyId}
      const suffix = `.${strategyId}`;
      const prefIdsForStrategy = allIds.filter(
        (id) => id.startsWith("user-pref.") && id.endsWith(suffix)
      );

      for (const id of prefIdsForStrategy) {
        await configService.delete({ id: id });
      }
    },
  };
}
