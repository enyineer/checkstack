/**
 * Strategy Service
 *
 * Manages notification strategy configuration (admin) and user preferences (per-user).
 * Uses ConfigService for automatic secret encryption on OAuth tokens.
 */

import { z } from "zod";
import {
  configBoolean,
  configString,
  type ConfigService,
  migrationChain,
  secret,
  storedSecretFieldsOf,
  Versioned,
} from "@checkstack/backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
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

export interface StrategyService {
  // ─────────────────────────────────────────────────────────────────────────
  // Admin Strategy Management
  // ─────────────────────────────────────────────────────────────────────────

  /** Get meta-config (enabled state) for a strategy */
  getStrategyMeta(strategyId: string): Promise<StrategyMetaConfig>;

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

  /** Get user's preference redacted (for frontend - secrets stripped) */
  getUserPreferenceRedacted(
    userId: string,
    strategyId: string
  ): Promise<Partial<UserPreferenceConfig> | undefined>;

  /** Set/update user's preference for a specific strategy */
  setUserPreference(
    userId: string,
    strategyId: string,
    preference: Partial<UserPreferenceConfig>
  ): Promise<void>;

  /** Get all preferences for a user redacted (for frontend - secrets stripped) */
  getAllUserPreferencesRedacted(userId: string): Promise<
    Array<{
      strategyId: string;
      preference: Partial<UserPreferenceConfig>;
    }>
  >;

  /** Get all preferences for a user (includes decrypted tokens - internal use) */
  getAllUserPreferences(userId: string): Promise<
    Array<{
      strategyId: string;
      preference: UserPreferenceConfig;
    }>
  >;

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
  const { configService } = deps;

  return {
    // ─────────────────────────────────────────────────────────────────────────
    // Admin Strategy Management
    // ─────────────────────────────────────────────────────────────────────────

    async getStrategyMeta(strategyId: string): Promise<StrategyMetaConfig> {
      const meta = await configService.get({ id: strategyMetaId(strategyId), config: strategyMetaConfig });
      return meta ?? { enabled: false };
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
      if (config !== undefined) return config;

      // Nothing stored. Strategies whose admin config is empty or fully
      // defaulted (e.g. Discord, where each user brings their own webhook)
      // never get an admin save, so treat "no required fields" as configured.
      const defaults = versioned.safeValidate({});
      return defaults.success ? defaults.data : undefined;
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
      return configService.get({ id: userPreferenceId(userId, strategyId), config: userPreferenceConfig });
    },

    async getUserPreferenceRedacted(
      userId: string,
      strategyId: string
    ): Promise<Partial<UserPreferenceConfig> | undefined> {
      return configService.getRedacted({ id: userPreferenceId(userId, strategyId), config: userPreferenceConfig });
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

      await configService.set({ id: userPreferenceId(userId, strategyId), config: userPreferenceConfig, data: merged });
    },

    async getAllUserPreferences(userId: string): Promise<
      Array<{
        strategyId: string;
        preference: UserPreferenceConfig;
      }>
    > {
      // List all config IDs and filter for user preferences
      const allIds = await configService.list();
      const prefix = `user-pref.${userId}.`;
      const userPrefIds = allIds.filter((id) => id.startsWith(prefix));

      const results: Array<{
        strategyId: string;
        preference: UserPreferenceConfig;
      }> = [];

      for (const id of userPrefIds) {
        const strategyId = id.slice(prefix.length);
        const pref = await configService.get({ id: id, config: userPreferenceConfig });
        if (pref) {
          results.push({ strategyId, preference: pref });
        }
      }

      return results;
    },

    async getAllUserPreferencesRedacted(userId: string): Promise<
      Array<{
        strategyId: string;
        preference: Partial<UserPreferenceConfig>;
      }>
    > {
      // List all config IDs and filter for user preferences
      const allIds = await configService.list();
      const prefix = `user-pref.${userId}.`;
      const userPrefIds = allIds.filter((id) => id.startsWith(prefix));

      const results: Array<{
        strategyId: string;
        preference: Partial<UserPreferenceConfig>;
      }> = [];

      for (const id of userPrefIds) {
        const strategyId = id.slice(prefix.length);
        const pref = await configService.getRedacted({ id: id, config: userPreferenceConfig });
        if (pref) {
          results.push({ strategyId, preference: pref });
        }
      }

      return results;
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
        const preference = await configService.get({ id, config: userPreferenceConfig });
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
