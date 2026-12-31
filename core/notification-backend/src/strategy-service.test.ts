import { markdownMessageFormat } from "@checkstack/notification-backend-api";
import { type NotificationStrategyRegistry, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { describe, it, expect, beforeEach, mock } from "bun:test";
import {
  createStrategyService,
  type StrategyService, isAccountLinked } from "./strategy-service";
import type { ConfigService } from "@checkstack/backend-api";
import { secret, Versioned } from "@checkstack/common";
import { z } from "zod";

const NO_CAPABILITIES = {
  digest: false,
  interactions: false,
  connectionTest: false,
  team: false,
  personal: false,
  oauth: false,
  threads: false,
  images: false,
  urgentPage: false,
  requiresPublicBaseUrl: false,
} as const;


/**
 * Unit tests for StrategyService.
 *
 * Tests cover:
 * - Admin strategy meta-config (enabled state)
 * - Admin strategy config management
 * - User preference management (with redacted methods)
 * - OAuth token storage and retrieval
 */

// Mock ConfigService implementation (using unknown casts for test flexibility)
function createMockConfigService(): ConfigService & {
  storage: Map<string, { data: unknown; version: number }>;
} {
  const storage = new Map<string, { data: unknown; version: number }>();

  return {
    storage,
    async set({ id, config, data }) {
      storage.set(id, { data, version: config.version });
    },
    get: (async ({ id }: { id: string }) => {
      const stored = storage.get(id);
      return stored?.data;
    }) as ConfigService["get"],
    getMany: (async ({
      entries,
      onUnreadable,
    }: Parameters<ConfigService["getMany"]>[0]) => {
      const found = new Map<string, unknown>();
      for (const { id } of entries) {
        if (storage.get(id)?.data === "broken") {
          const error = new Error("cannot decrypt");
          if (!onUnreadable) throw error;
          onUnreadable({ id, error });
          continue;
        }
        const stored = storage.get(id);
        if (stored) found.set(id, stored.data);
      }
      return found;
    }) as ConfigService["getMany"],
    getRedacted: (async ({ id }: { id: string }) => {
      const stored = storage.get(id);
      if (!stored) return undefined;

      // Strip fields branded as secret (accessToken, refreshToken)
      const data = stored.data as Record<string, unknown>;
      const redacted = { ...data };
      delete redacted.accessToken;
      delete redacted.refreshToken;
      return redacted;
    }) as ConfigService["getRedacted"],
    async delete({ id }) {
      storage.delete(id);
    },
    async list() {
      return [...storage.keys()];
    },
  };
}

// Mock strategy for testing
const testStrategyConfig = new Versioned({
  version: 1,
  schema: z.object({
    smtpHost: z.string(),
    smtpPort: z.number(),
  }),
});

const testUserConfig = new Versioned({
  version: 1,
  schema: z.object({
    phoneNumber: z.string(),
  }),
});

function createMockRegistry(): NotificationStrategyRegistry & {
  strategies: Map<string, RegisteredNotificationStrategy>;
} {
  const strategies = new Map<
    string,
    RegisteredNotificationStrategy
  >();

  // Add test strategy
  strategies.set("test-plugin.smtp", {
    id: "smtp",
    qualifiedId: "test-plugin.smtp",
    ownerPluginId: "test-plugin",
    accessRuleId: "test-plugin.strategy.smtp.manage",
    label: "SMTP Email",
    description: "Send emails via SMTP",
    contactResolution: { type: "auth-email" },
    messageFormat: markdownMessageFormat,
    capabilities: NO_CAPABILITIES,
    config: testStrategyConfig,
    send: async () => ({ ok: true }),
  } satisfies RegisteredNotificationStrategy);

  strategies.set("test-plugin.sms", {
    id: "sms",
    qualifiedId: "test-plugin.sms",
    ownerPluginId: "test-plugin",
    accessRuleId: "test-plugin.strategy.sms.manage",
    label: "SMS",
    description: "Send SMS messages",
    contactResolution: { type: "user-config", field: "phoneNumber" },
    messageFormat: markdownMessageFormat,
    capabilities: NO_CAPABILITIES,
    config: testStrategyConfig,
    userConfig: testUserConfig,
    send: async () => ({ ok: true }),
  } satisfies RegisteredNotificationStrategy);

  return {
    strategies,
    forPlugin: () => ({ register: mock(() => {}) }),
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => strategies.get(id),
    getStrategies: () => [...strategies.values()],
    getStrategiesForUser: ({ accessRules: _rules }: { accessRules: ReadonlySet<string> }) => [...strategies.values()],
  };
}

// Mock database (not used since we're using ConfigService)
const mockDb = {} as Parameters<typeof createStrategyService>[0]["db"];

describe("StrategyService", () => {
  let configService: ReturnType<typeof createMockConfigService>;
  let registry: ReturnType<typeof createMockRegistry>;
  let strategyService: StrategyService;

  /** The registered strategy the typed config accessors take. */
  const strategyRef = (id: string): RegisteredNotificationStrategy => {
    const strategy = registry.strategies.get(id);
    if (!strategy) throw new Error(`test strategy ${id} missing`);
    return strategy;
  };

  beforeEach(() => {
    configService = createMockConfigService();
    registry = createMockRegistry();
    strategyService = createStrategyService({
      db: mockDb,
      configService,
      strategyRegistry: registry,
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Strategy Meta-Config (Admin)
  // ─────────────────────────────────────────────────────────────────────────

  describe("getStrategyMeta", () => {
    it("returns default disabled state when no config exists", async () => {
      const meta = await strategyService.getStrategyMeta("test-plugin.smtp");
      expect(meta.enabled).toBe(false);
    });

    it("returns stored enabled state", async () => {
      await strategyService.setStrategyMeta("test-plugin.smtp", {
        enabled: true,
      });

      const meta = await strategyService.getStrategyMeta("test-plugin.smtp");
      expect(meta.enabled).toBe(true);
    });
  });

  describe("setStrategyMeta", () => {
    it("stores enabled state", async () => {
      await strategyService.setStrategyMeta("test-plugin.smtp", {
        enabled: true,
      });

      const stored = configService.storage.get(
        "strategy.test-plugin.smtp.meta"
      );
      expect(stored?.data).toEqual({ enabled: true });
    });

    it("can toggle enabled state", async () => {
      await strategyService.setStrategyMeta("test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setStrategyMeta("test-plugin.smtp", {
        enabled: false,
      });

      const meta = await strategyService.getStrategyMeta("test-plugin.smtp");
      expect(meta.enabled).toBe(false);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // User Preferences
  // ─────────────────────────────────────────────────────────────────────────

  describe("getUserPreference", () => {
    it("returns undefined when no preference exists", async () => {
      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.smtp"
      );
      expect(pref).toBeUndefined();
    });

    it("returns stored preference", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        enabled: true,
      });

      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.smtp"
      );
      expect(pref?.enabled).toBe(true);
    });
  });

  describe("setUserPreference", () => {
    it("stores user preference", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.sms", {
        enabled: true,
        userConfig: { phoneNumber: "+1234567890" },
      });

      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.sms"
      );
      expect(pref?.userConfig).toEqual({ phoneNumber: "+1234567890" });
    });

    it("merges with existing preference", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        userConfig: { setting: "value" },
      });

      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.smtp"
      );
      expect(pref?.enabled).toBe(true);
      expect(pref?.userConfig).toEqual({ setting: "value" });
    });
  });

  describe("getUserPreferences", () => {
    it("returns all preferences for a user", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setUserPreference("user-123", "test-plugin.sms", {
        enabled: false,
      });

      const prefs = await strategyService.getUserPreferences({
        userId: "user-123",
        strategyIds: ["test-plugin.smtp", "test-plugin.sms", "test-plugin.none"],
      });

      expect(prefs.size).toBe(2);
      expect([...prefs.keys()].sort()).toEqual([
        "test-plugin.sms",
        "test-plugin.smtp",
      ]);
    });

    it("reports a preference that cannot be read and returns the others", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setUserPreference("user-123", "test-plugin.sms", {
        enabled: true,
      });
      const broken = [...configService.storage.keys()].find((id) =>
        id.includes("test-plugin.sms"),
      );
      configService.storage.set(broken!, { data: "broken", version: 1 });
      const args = {
        userId: "user-123",
        strategyIds: ["test-plugin.smtp", "test-plugin.sms"],
      };
      const unreadable: string[] = [];
      const prefs = await strategyService.getUserPreferences({
        ...args,
        onUnreadable: ({ strategyId }) => unreadable.push(strategyId),
      });
      expect([...prefs.keys()]).toEqual(["test-plugin.smtp"]);
      expect(unreadable).toEqual(["test-plugin.sms"]);
      // Without a way to report it, the read still fails.
      await expect(strategyService.getUserPreferences(args)).rejects.toThrow(
        "cannot decrypt",
      );
    });
  });

  describe("deleteUserPreferences", () => {
    it("deletes all preferences for a user", async () => {
      await strategyService.setUserPreference("user-123", "test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setUserPreference("user-123", "test-plugin.sms", {
        enabled: true,
      });

      await strategyService.deleteUserPreferences("user-123");

      const prefs = await strategyService.getUserPreferences({
        userId: "user-123",
        strategyIds: ["test-plugin.smtp", "test-plugin.sms"],
      });
      expect(prefs.size).toBe(0);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // OAuth Token Storage
  // ─────────────────────────────────────────────────────────────────────────

  describe("storeOAuthTokens", () => {
    it("stores OAuth tokens with preference", async () => {
      const expiresAt = new Date("2025-01-01T00:00:00Z");

      await strategyService.storeOAuthTokens({
        userId: "user-123",
        strategyId: "test-plugin.slack",
        externalId: "U123ABC",
        accessToken: "xoxb-access-token",
        refreshToken: "xoxb-refresh-token",
        expiresAt,
      });

      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.slack"
      );

      expect(pref?.enabled).toBe(true);
      expect(pref?.externalId).toBe("U123ABC");
      // Cast to string to bypass secret branding in test assertions
      expect(String(pref?.accessToken)).toBe("xoxb-access-token");
      expect(String(pref?.refreshToken)).toBe("xoxb-refresh-token");
      expect(pref?.linkedAt).toBeDefined();
    });
  });

  describe("getOAuthTokens", () => {
    it("returns decrypted tokens for internal use", async () => {
      await strategyService.storeOAuthTokens({
        userId: "user-123",
        strategyId: "test-plugin.slack",
        externalId: "U123ABC",
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresAt: new Date("2025-01-01T00:00:00Z"),
      });

      const tokens = await strategyService.getOAuthTokens(
        "user-123",
        "test-plugin.slack"
      );

      expect(tokens?.externalId).toBe("U123ABC");
      expect(tokens?.accessToken).toBe("access-token");
      expect(tokens?.refreshToken).toBe("refresh-token");
      expect(tokens?.expiresAt).toBeInstanceOf(Date);
    });

    it("returns undefined when no tokens exist", async () => {
      const tokens = await strategyService.getOAuthTokens(
        "user-123",
        "test-plugin.slack"
      );
      expect(tokens).toBeUndefined();
    });
  });

  describe("clearOAuthTokens", () => {
    it("clears OAuth tokens while preserving other preference data", async () => {
      await strategyService.storeOAuthTokens({
        userId: "user-123",
        strategyId: "test-plugin.slack",
        externalId: "U123ABC",
        accessToken: "access-token",
      });

      await strategyService.clearOAuthTokens("user-123", "test-plugin.slack");

      const tokens = await strategyService.getOAuthTokens(
        "user-123",
        "test-plugin.slack"
      );
      expect(tokens).toBeUndefined();

      // Preference should still exist but without tokens
      const pref = await strategyService.getUserPreference(
        "user-123",
        "test-plugin.slack"
      );
      expect(pref?.enabled).toBe(true);
      expect(pref?.accessToken).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Strategy Cleanup
  // ─────────────────────────────────────────────────────────────────────────

  describe("getStoredStrategySecretFields", () => {
    const secretConfig = new Versioned({
      version: 1,
      schema: z.object({
        host: z.string().default("h"),
        password: secret().optional(),
      }),
    });
    const ref = { qualifiedId: "test-plugin.secretive", config: secretConfig };

    it("is empty until the secret is saved with a value", async () => {
      expect(await strategyService.getStoredStrategySecretFields({ strategy: ref })).toEqual([]);
      await strategyService.setStrategyConfig({ strategy: ref, config: { host: "h" } });
      expect(await strategyService.getStoredStrategySecretFields({ strategy: ref })).toEqual([]);
      await strategyService.setStrategyConfig({ strategy: ref, config: { host: "h", password: "p" } });
      expect(await strategyService.getStoredStrategySecretFields({ strategy: ref })).toEqual(["password"]);
    });
  });

  describe("getStrategyConfig", () => {
    it("returns undefined when nothing is stored and the schema requires fields", async () => {
      const config = await strategyService.getStrategyConfig({ strategy: strategyRef("test-plugin.smtp") });
      expect(config).toBeUndefined();
    });

    it("falls back to schema defaults when nothing is stored and no admin config is required", async () => {
      // e.g. Discord: users supply their own webhook, admin config is `{}`
      registry.strategies.set("test-plugin.discord", {
        id: "discord",
        qualifiedId: "test-plugin.discord",
        ownerPluginId: "test-plugin",
        accessRuleId: "test-plugin.strategy.discord.manage",
        label: "Discord",
        description: "Discord webhooks",
        contactResolution: { type: "user-config", field: "webhookUrl" },
        messageFormat: markdownMessageFormat,
        capabilities: NO_CAPABILITIES,
        config: new Versioned({
          version: 1,
          schema: z.object({ username: z.string().default("Checkstack") }),
        }),
            send: async () => ({ ok: true }),
      } satisfies RegisteredNotificationStrategy);

      const config = await strategyService.getStrategyConfig({ strategy: strategyRef("test-plugin.discord") });
      expect(config).toEqual({ username: "Checkstack" });
    });

    it("prefers the stored config over schema defaults", async () => {
      await strategyService.setStrategyConfig({ strategy: strategyRef("test-plugin.smtp"), config: {
        smtpHost: "mail.example.com",
        smtpPort: 587,
      } });
      const config = await strategyService.getStrategyConfig({ strategy: strategyRef("test-plugin.smtp") });
      expect(config).toEqual({ smtpHost: "mail.example.com", smtpPort: 587 });
    });
  });

  describe("deleteStrategyConfig", () => {
    it("deletes admin config for a strategy", async () => {
      // Set config first
      await strategyService.setStrategyConfig({ strategy: strategyRef("test-plugin.smtp"), config: {
        smtpHost: "mail.example.com",
        smtpPort: 587,
      } });

      await strategyService.deleteStrategyConfig("test-plugin.smtp");

      const config = await strategyService.getStrategyConfig({ strategy: strategyRef("test-plugin.smtp") });
      expect(config).toBeUndefined();
    });
  });

  describe("deleteAllStrategyConfigs", () => {
    it("deletes both meta and config for a strategy", async () => {
      // Set meta and config
      await strategyService.setStrategyMeta("test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setStrategyConfig({ strategy: strategyRef("test-plugin.smtp"), config: {
        smtpHost: "mail.example.com",
        smtpPort: 587,
      } });

      await strategyService.deleteAllStrategyConfigs("test-plugin.smtp");

      const meta = await strategyService.getStrategyMeta("test-plugin.smtp");
      const config = await strategyService.getStrategyConfig({ strategy: strategyRef("test-plugin.smtp") });

      expect(meta.enabled).toBe(false); // Default when not found
      expect(config).toBeUndefined();
    });
  });

  describe("deleteAllUserPreferencesForStrategy", () => {
    it("deletes all user preferences for a specific strategy", async () => {
      // Set preferences for multiple users for the same strategy
      await strategyService.setUserPreference("user-1", "test-plugin.smtp", {
        enabled: true,
      });
      await strategyService.setUserPreference("user-2", "test-plugin.smtp", {
        enabled: false,
      });
      await strategyService.setUserPreference("user-3", "test-plugin.smtp", {
        enabled: true,
      });

      // Also set a preference for a different strategy (should not be deleted)
      await strategyService.setUserPreference("user-1", "test-plugin.sms", {
        enabled: true,
      });

      await strategyService.deleteAllUserPreferencesForStrategy(
        "test-plugin.smtp"
      );

      // All smtp preferences should be deleted
      const pref1 = await strategyService.getUserPreference(
        "user-1",
        "test-plugin.smtp"
      );
      const pref2 = await strategyService.getUserPreference(
        "user-2",
        "test-plugin.smtp"
      );
      const pref3 = await strategyService.getUserPreference(
        "user-3",
        "test-plugin.smtp"
      );
      expect(pref1).toBeUndefined();
      expect(pref2).toBeUndefined();
      expect(pref3).toBeUndefined();

      // SMS preference should still exist
      const smsPref = await strategyService.getUserPreference(
        "user-1",
        "test-plugin.sms"
      );
      expect(smsPref?.enabled).toBe(true);
    });
  });
});

describe("isAccountLinked", () => {
  it("a link without an external id does not count", () => {
    const linkedAt = new Date(0).toISOString();
    expect(isAccountLinked({ preference: undefined })).toBe(false);
    expect(isAccountLinked({ preference: { linkedAt, externalId: "" } })).toBe(false);
    expect(isAccountLinked({ preference: { linkedAt, externalId: undefined } })).toBe(false);
    expect(isAccountLinked({ preference: { linkedAt, externalId: "oid-1" } })).toBe(true);
  });
});

describe("getStrategySettings", () => {
  it("marks a strategy whose settings cannot be read and still reads the others", async () => {
    const configService = createMockConfigService();
    const registry = createMockRegistry();
    const service = createStrategyService({
      db: {} as never,
      configService,
      strategyRegistry: registry,
    });
    const strategies = registry.getStrategies();
    for (const strategy of strategies) {
      await service.setStrategyMeta(strategy.qualifiedId, { enabled: true });
      await service.setStrategyConfig({
        strategy,
        config: { smtpHost: "mail", smtpPort: 25 },
      });
    }
    const brokenKey = [...configService.storage.keys()].find(
      (key) => key.includes("test-plugin.sms") && !key.endsWith(".meta"),
    );
    configService.storage.set(brokenKey ?? "", { data: "broken", version: 1 });
    const settings = await service.getStrategySettings({ strategies });
    expect(settings.get("test-plugin.sms")?.unreadable).toBe(true);
    expect(settings.get("test-plugin.smtp")).toMatchObject({
      unreadable: false,
      meta: { enabled: true },
      config: { smtpHost: "mail", smtpPort: 25 },
    });
  });
});
