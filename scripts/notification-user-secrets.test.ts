import { beforeAll, describe, expect, it } from "bun:test";
import { z } from "zod";
import { ConfigServiceImpl } from "../core/backend/src/services/config-service";
import { type SafeDatabase } from "../core/backend-api/src/index";
import { Versioned, secret, type Logger } from "../core/common/src/index";
import { createStrategyService } from "../core/notification-backend/src/strategy-service";

/**
 * SECURITY: the secrets of a person's channel settings (a Gotify app token, a
 * Pushover user key, a webhook signing secret). They were stored in the clear
 * and returned by `getUserDeliveryChannels`, because the preference record held
 * the strategy's settings as an open object no walk looked into. Runs the real
 * strategy service over the real config service.
 */
const logger: Logger = { info() {}, warn() {}, error() {}, debug() {} };
const strategy = {
  qualifiedId: "test-plugin.push",
  config: new Versioned({ version: 1, schema: z.object({}) }),
  userConfig: new Versioned({
    version: 1,
    schema: z.object({ server: z.string(), appToken: secret() }),
  }),
};
const registry = {
  getStrategy: ({ qualifiedId }: { qualifiedId: string }) =>
    qualifiedId === strategy.qualifiedId ? strategy : undefined,
  getStrategies: () => [strategy],
} as unknown as Parameters<typeof createStrategyService>[0]["strategyRegistry"];

describe("secrets in a person's channel settings", () => {
  const id = "user-pref.user-1.test-plugin.push";
  const row = () =>
    new Map<string, unknown>([
      [
        id,
        {
          version: 1,
          pluginId: "notification",
          // Exactly what v0.149.0 and v1.0.0-rc.18 stored: the settings were
          // an open record, so their secrets stayed in the clear.
          data: { enabled: true, userConfig: { server: "https://push", appToken: "clear-token" } },
        },
      ],
    ]);
  /** The real config service over one in-memory table. */
  const realService = (rows: Map<string, unknown>) => {
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [...rows].filter(([key]) => key === id).map(([, data]) => ({ data })),
            then: (done: (value: unknown) => unknown) =>
              done([...rows.keys()].map((configId) => ({ configId }))),
          }),
        }),
      }),
      insert: () => ({
        values: (value: { configId: string; data: unknown }) => {
          rows.set(value.configId, value.data);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    } as unknown as SafeDatabase<Record<string, unknown>>;
    return createStrategyService({
      db: {} as never,
      configService: new ConfigServiceImpl("notification", db, logger, {
        reencryptDelayMs: 0,
      }),
      strategyRegistry: registry,
    });
  };

  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY ??= "0123456789abcdef".repeat(4);
  });

  it("are encrypted at the next start, without a save", async () => {
    const rows = row();
    const service = realService(rows);
    await service.healStoredConfigs({
      advisoryLock: { tryAcquire: async () => ({ release: async () => {} }) },
      logger: logger,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(JSON.stringify(rows.get(id))).not.toContain("clear-token");
    const pref = await service.getUserPreference("user-1", "test-plugin.push");
    expect(pref?.userConfig).toEqual({ server: "https://push", appToken: "clear-token" });
  });

  it("are not returned to the browser, and survive a save that leaves them blank", async () => {
    const rows = row();
    const service = realService(rows);
    const pref = await service.getUserPreference("user-1", "test-plugin.push");
    const view = service.viewUserConfig({
      strategyId: "test-plugin.push",
      userConfig: pref?.userConfig,
    });
    expect(view).toEqual({
      config: { server: "https://push" },
      storedSecretFields: ["appToken"],
    });
    await service.setUserPreference("user-1", "test-plugin.push", {
      userConfig: { server: "https://new", appToken: "" },
    });
    expect(JSON.stringify(rows.get(id))).not.toContain("clear-token");
    expect(
      (await service.getUserPreference("user-1", "test-plugin.push"))?.userConfig,
    ).toEqual({ server: "https://new", appToken: "clear-token" });
  });

  it("are not returned for a channel that is not installed", async () => {
    expect(
      realService(row()).viewUserConfig({
        strategyId: "gone.push",
        userConfig: { appToken: "clear-token" },
      }),
    ).toBeUndefined();
  });

  it("unlinking an account removes its stored tokens", async () => {
    const rows = new Map<string, unknown>();
    const service = realService(rows);
    await service.storeOAuthTokens({
      userId: "user-1",
      strategyId: "test-plugin.push",
      externalId: "U1",
      accessToken: "oauth-token",
      refreshToken: "oauth-refresh",
    });
    await service.clearOAuthTokens("user-1", "test-plugin.push");
    const pref = await service.getUserPreference("user-1", "test-plugin.push");
    expect(pref?.accessToken).toBeUndefined();
    expect(pref?.refreshToken).toBeUndefined();
  });
});

