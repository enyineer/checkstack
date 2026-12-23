import type { SecretBackend } from "@checkstack/secrets-backend-api";
import type { SecretsBackendConfigValues } from "@checkstack/secrets-common";
import { extractErrorMessage } from "@checkstack/common";
import {
  createVaultClient,
  type FetchLike,
  type VaultClient,
  type VaultSession,
} from "./vault-client";
import {
  vaultStoredConfig,
  type VaultConfigStore,
  type StoredVaultConfig,
} from "./vault-config-store";
import type { VaultIndexStore } from "./index-store";
import { VAULT_SECRET_BACKEND_ID } from "./index-store";
import { createValueCache, type ValueCache } from "./cache";

import { vaultConfigForm } from "./vault-config-form";

/** Default read-through value cache TTL (capped lifetime for rotated values). */
const DEFAULT_VALUE_TTL_MS = 5 * 60 * 1000;

export interface VaultBackendDeps {
  indexStore: VaultIndexStore;
  configStore: VaultConfigStore;
  /** Injectable fetch (defaults to global fetch) so tests use a fake Vault. */
  fetchImpl?: FetchLike;
  /** Read-through cache TTL in ms (default 5m). */
  valueTtlMs?: number;
  /** Injectable clock for deterministic session/cache expiry in tests. */
  now?: () => number;
}

/**
 * HashiCorp Vault {@link SecretBackend}. Read-through: `get` maps a name via
 * the index to a KV v2 path/key, logs in (token / AppRole / OIDC, cached
 * until lease expiry), reads the value, and caches it with a TTL. `list`
 * returns index metadata only. `set`/`delete` are intentionally NOT
 * implemented — Vault is read-through; secrets are written in Vault and
 * indexed here via the admin index API (a separate concern).
 */
export function createVaultBackend(deps: VaultBackendDeps): SecretBackend {
  const fetchImpl: FetchLike =
    deps.fetchImpl ??
    ((url, init) =>
      fetch(url, init).then((r) => ({
        ok: r.ok,
        status: r.status,
        json: () => r.json(),
        text: () => r.text(),
      })));
  const now = deps.now ?? (() => Date.now());
  const valueCache: ValueCache = createValueCache({
    ttlMs: deps.valueTtlMs ?? DEFAULT_VALUE_TTL_MS,
    now,
  });

  // Cached client + session, rebuilt when config changes or the session
  // lease expires.
  let client: VaultClient | undefined;
  let clientConfigKey: string | undefined;
  let session: VaultSession | undefined;

  const buildClient = async (): Promise<{
    client: VaultClient;
    config: StoredVaultConfig;
  }> => {
    const config = await deps.configStore.load();
    if (!config) {
      throw new Error("Vault backend is not configured.");
    }
    // Rebuild the client (and drop the session) when config changes.
    const key = JSON.stringify({
      address: config.address,
      mount: config.mount,
      authMethod: config.authMethod,
      role: config.role,
      authMount: config.authMount,
      namespace: config.namespace,
      hasCred: config.credential !== undefined,
    });
    if (!client || clientConfigKey !== key) {
      client = createVaultClient({
        config: {
          address: config.address,
          mount: config.mount,
          authMethod: config.authMethod,
          role: config.role,
          authMount: config.authMount,
          namespace: config.namespace,
          credential: config.credential,
        },
        fetchImpl,
      });
      clientConfigKey = key;
      session = undefined;
    }
    return { client, config };
  };

  const ensureSession = async (c: VaultClient): Promise<VaultSession> => {
    if (session && now() < session.expiresAtMs) {
      return session;
    }
    session = await c.login();
    return session;
  };

  /** Sign in with a config; reports status only, never a value. */
  const checkLogin = async (config: StoredVaultConfig) => {
    try {
      const draftClient = createVaultClient({
        config: {
          address: config.address,
          mount: config.mount,
          authMethod: config.authMethod,
          role: config.role,
          authMount: config.authMount,
          namespace: config.namespace,
          credential: config.credential,
        },
        fetchImpl,
      });
      await draftClient.login();
      return { ok: true, message: "Vault authentication succeeded." };
    } catch (error) {
      return { ok: false, message: extractErrorMessage(error) };
    }
  };

  /** A validated form value merged with the stored credential (kept when omitted). */
  const mergeConfig = async ({
    values,
    clearSecrets = [],
  }: {
    values: Record<string, unknown>;
    clearSecrets?: string[];
  }): Promise<StoredVaultConfig> => {
    const { schema } = vaultConfigForm;
    const parsed = schema.parse(values);
    const existing = await deps.configStore.load();
    const credential = clearSecrets.includes("credential")
      ? undefined
      : (parsed.credential ?? existing?.credential);
    return {
      address: parsed.address,
      mount: parsed.mount,
      authMethod: parsed.authMethod,
      role: parsed.role,
      authMount: parsed.authMount,
      namespace: parsed.namespace,
      credential,
    };
  };

  return {
    id: VAULT_SECRET_BACKEND_ID,
    label: "HashiCorp Vault",
    description:
      "Values stay in HashiCorp Vault. Checkstack only keeps their names. Create and rotate them in Vault.",
    icon: "ShieldCheck",
    config: vaultStoredConfig,
    // Read-through: Checkstack never writes to Vault.
    capabilities: {
      write: false,
      default: false,
      versions: false,
      rotate: false,
    },

    async get({ name }) {
      const cached = valueCache.get(name);
      if (cached !== undefined) return { value: cached };

      const entry = await deps.indexStore.lookup(name);
      if (!entry) return;

      const { client: c } = await buildClient();
      const sess = await ensureSession(c);
      const data = await c.readKvV2({
        clientToken: sess.clientToken,
        path: entry.vaultPath,
      });
      const raw = data[entry.vaultKey];
      if (raw === undefined) {
        throw new Error(
          `Vault secret "${name}" has no key "${entry.vaultKey}" at its path.`,
        );
      }
      const value = typeof raw === "string" ? raw : JSON.stringify(raw);
      valueCache.set(name, value);
      return { value };
    },

    list({ cursor, limit }) {
      return deps.indexStore.list({ cursor, limit });
    },

    dispose() {
      // Drop the cached client, session and values so nothing outlives the plugin.
      client = undefined;
      clientConfigKey = undefined;
      session = undefined;
      valueCache.clear();
    },

    async testConnection() {
      try {
        const { client: c } = await buildClient();
        // Force a fresh login so a bad credential is reported clearly.
        session = undefined;
        await ensureSession(c);
        return { ok: true, message: "Vault authentication succeeded." };
      } catch (error) {
        return { ok: false, message: extractErrorMessage(error) };
      }
    },

    connection: {
      form: vaultConfigForm,

      async configure({ values, clearSecrets }): Promise<void> {
        await deps.configStore.save(
          await mergeConfig({ values, clearSecrets }),
        );
        // Config changed → drop cached client/session/values.
        client = undefined;
        clientConfigKey = undefined;
        session = undefined;
        valueCache.clear();
      },

      async load(): Promise<SecretsBackendConfigValues | undefined> {
        const redacted = await deps.configStore.loadRedacted();
        if (!redacted?.address || !redacted.authMethod) return undefined;
        const full = await deps.configStore.load();
        const values: Record<string, unknown> = {
          address: redacted.address,
          mount: redacted.mount ?? "secret",
          authMethod: redacted.authMethod,
          ...(redacted.role === undefined ? {} : { role: redacted.role }),
          ...(redacted.authMount === undefined
            ? {}
            : { authMount: redacted.authMount }),
          ...(redacted.namespace === undefined
            ? {}
            : { namespace: redacted.namespace }),
        };
        return {
          values,
          storedSecretFields:
            full?.credential === undefined ? [] : ["credential"],
        };
      },

      async testConnection({ values }) {
        return checkLogin(await mergeConfig({ values }));
      },
    },
  };
}
