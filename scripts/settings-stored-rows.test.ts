import { beforeAll, describe, expect, it } from "bun:test";
import { type SafeDatabase, type SettingsService } from "../core/backend-api/src/index";
import { type Logger } from "../core/common/src/index";
import { createSettingsService, encrypt } from "../core/backend-api/src/host";
import type { SettingsStoreDefinition } from "../core/common/src/index";
import { ConfigServiceImpl } from "../core/backend/src/services/config-service";
import { retentionSettings } from "../core/notification-common/src/retention-settings";
import { registrationSettings } from "../core/auth-common/src/registration-settings";
import { mcpOAuthSettings } from "../core/auth-common/src/mcp-oauth-settings";
import { notificationDefaultsSettings } from "../core/healthcheck-common/src/notification-defaults-settings";
import { globalSandboxDefaultSettings } from "../core/backend-api/src/script-sandbox/global-default";
import { backendConfigSettings } from "../core/secrets-backend/src/backend-config-store";
import { vaultConfigSettings } from "../plugins/secrets-backend-vault/src/vault-config-store";

/**
 * DATA NEVER BREAKS. Every settings set that replaced a hand-written
 * `ConfigService` get/set pair keeps its persisted config id and version, so a
 * `plugin_configs` row written BEFORE the migration still loads, decrypts and
 * is written back under the same key. Each case below stores a row exactly as
 * the old code wrote it (id, `{ version, pluginId, data }` envelope, secrets
 * encrypted in place) and reads it through the new settings definition.
 */

const logger: Logger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
};

interface Written {
  pluginId: string;
  configId: string;
  data: { version: number; pluginId: string; data: Record<string, unknown> };
}

/** A db whose select resolves to one stored row; captures what `set` writes. */
function dbWithRow({ row }: { row: { data: unknown } | undefined }) {
  const written: Written[] = [];
  const chain = {
    from() {
      return this;
    },
    where() {
      return this;
    },
    limit() {
      return Promise.resolve(row ? [row] : []);
    },
  };
  const db = {
    select: () => chain,
    insert: () => ({
      values(value: Written) {
        written.push(value);
        return { onConflictDoUpdate: () => Promise.resolve() };
      },
    }),
  } as unknown as SafeDatabase<Record<string, unknown>>;
  return { db, written };
}

function settingsFor({
  pluginId,
  row,
}: {
  pluginId: string;
  row: { data: unknown } | undefined;
}): { settings: SettingsService; written: Written[] } {
  const { db, written } = dbWithRow({ row });
  const config = new ConfigServiceImpl(pluginId, db, logger);
  return { settings: createSettingsService({ config }), written };
}

function oldRow({
  version = 1,
  pluginId,
  data,
}: {
  version?: number;
  pluginId: string;
  data: Record<string, unknown>;
}) {
  return { data: { version, pluginId, data } };
}

describe("settings sets keep their persisted id and version", () => {
  const expected: Array<[SettingsStoreDefinition, string, number]> = [
    [retentionSettings, "notification.retention", 1],
    [registrationSettings, "platform.registration", 1],
    [mcpOAuthSettings, "ai.mcp-oauth", 1],
    [notificationDefaultsSettings, "healthcheck.notification-defaults", 1],
    [globalSandboxDefaultSettings, "script-sandbox:global-default", 1],
    [backendConfigSettings, "backend-config", 2],
    [vaultConfigSettings, "vault-config", 1],
  ];
  for (const [def, id, version] of expected) {
    it(`${id} is stored as v${version}`, () => {
      expect(def.id).toBe(id);
      expect(def.config.version).toBe(version);
    });
  }
});

describe("rows written before the settings migration still load", () => {
  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("notification retention", async () => {
    const { settings } = settingsFor({
      pluginId: "notification",
      row: oldRow({
        pluginId: "notification",
        data: { enabled: true, retentionDays: 14 },
      }),
    });
    expect(await settings.get(retentionSettings)).toEqual({
      enabled: true,
      retentionDays: 14,
    });
  });

  it("notification retention row missing a field falls back to the default for it", async () => {
    const { settings } = settingsFor({
      pluginId: "notification",
      row: oldRow({ pluginId: "notification", data: { enabled: true } }),
    });
    expect(await settings.get(retentionSettings)).toEqual({
      enabled: true,
      retentionDays: 30,
    });
  });

  it("platform registration", async () => {
    const { settings } = settingsFor({
      pluginId: "auth",
      row: oldRow({ pluginId: "auth", data: { allowRegistration: false } }),
    });
    expect(await settings.get(registrationSettings)).toEqual({
      allowRegistration: false,
      allowPasswordForProviderUsers: false,
    });
  });

  it("MCP OAuth settings with every field the old schema required", async () => {
    const stored = {
      enabled: true,
      allowDynamicClientRegistration: true,
      dcrRateLimitMax: 9,
      dcrRateLimitWindowSeconds: 600,
      writeTools: "none",
      accessTokenTtlSeconds: 1800,
      refreshTokenTtlSeconds: 86_400,
    };
    const { settings } = settingsFor({
      pluginId: "auth",
      row: oldRow({ pluginId: "auth", data: stored }),
    });
    const loaded = await settings.get(mcpOAuthSettings);
    expect(loaded).toMatchObject({
      enabled: true,
      allowDynamicClientRegistration: true,
      dcrRateLimitMax: 9,
      accessTokenTtlSeconds: 1800,
    });
  });

  it("healthcheck notification defaults", async () => {
    const { settings } = settingsFor({
      pluginId: "healthcheck",
      row: oldRow({
        pluginId: "healthcheck",
        data: { suppressDeEscalations: true },
      }),
    });
    expect(await settings.get(notificationDefaultsSettings)).toEqual({
      suppressDeEscalations: true,
    });
  });

  it("global sandbox default, and 'never saved' stays distinguishable", async () => {
    const stored = {
      enabled: false,
      onUnavailable: "degrade",
      resources: {},
      filesystem: {},
      network: { mode: "deny" },
      privilege: {},
    };
    const saved = settingsFor({
      pluginId: "script-packages",
      row: oldRow({ pluginId: "script-packages", data: stored }),
    });
    const loaded = await saved.settings.find(globalSandboxDefaultSettings);
    expect(loaded?.enabled).toBe(false);
    expect(loaded?.network.mode).toBe("deny");

    const never = settingsFor({ pluginId: "script-packages", row: undefined });
    expect(await never.settings.find(globalSandboxDefaultSettings)).toBeUndefined();
  });

  it("secrets backend config", async () => {
    const { settings, written } = settingsFor({
      pluginId: "secrets",
      row: oldRow({
        pluginId: "secrets",
        data: {
          activeBackend: "vault",
          vault: {
            address: "https://vault.example",
            mount: "secret",
            authMethod: "token",
          },
          lastCheck: {
            backend: "vault",
            ok: true,
            checkedAt: "2026-01-01T00:00:00.000Z",
          },
        },
      }),
    });
    // A row written before backend ids were qualified (version 1) names the
    // chosen backend by its bare id; reading migrates it to the qualified id.
    const loaded = await settings.find(backendConfigSettings);
    expect(loaded?.activeBackend).toBe("secrets-backend-vault.vault");
    expect(loaded?.lastCheck?.backend).toBe("secrets-backend-vault.vault");
    expect(loaded?.vault?.address).toBe("https://vault.example");
    expect(loaded?.lastCheck?.ok).toBe(true);

    // Writing back keeps the persisted id and stores the current version.
    await settings.set({ def: backendConfigSettings, value: loaded! });
    expect(written[0]?.configId).toBe("backend-config");
    expect(written[0]?.data.version).toBe(2);
  });

  it("vault connection with its encrypted credential", async () => {
    const { settings } = settingsFor({
      pluginId: "secrets-backend-vault",
      row: oldRow({
        pluginId: "secrets-backend-vault",
        data: {
          address: "https://vault.example",
          mount: "kv",
          authMethod: "approle",
          role: "checkstack",
          credential: encrypt("approle-secret"),
        },
      }),
    });
    const loaded = await settings.find(vaultConfigSettings);
    expect(loaded).toMatchObject({
      address: "https://vault.example",
      mount: "kv",
      authMethod: "approle",
      credential: "approle-secret",
    });
    const redacted = await settings.findRedacted(vaultConfigSettings);
    expect(redacted).not.toHaveProperty("credential");
    expect(redacted?.address).toBe("https://vault.example");
  });

  it("never-saved settings read as the declared default or as undefined", async () => {
    const { settings } = settingsFor({ pluginId: "notification", row: undefined });
    expect(await settings.get(retentionSettings)).toEqual({
      enabled: false,
      retentionDays: 30,
    });
    expect(await settings.find(retentionSettings)).toBeUndefined();
  });
});
