import {
  withBoundedBody,
  boundedFetch,
} from "@checkstack/backend-api";
import {
  assertKeptSecretsStayWithDestination,
  type SecretBackend,
} from "@checkstack/secrets-backend-api";
import {
  SECRET_NAME_REGEX,
  type SecretMetadata,
  type SecretsBackendConfigValues,
} from "@checkstack/secrets-common";
import {
  SECRET_CLEAR_SENTINEL,
  countLabel,
  extractErrorMessage,
} from "@checkstack/common";
import {
  createVaultClient,
  VaultNotFoundError,
  VaultStatusError,
  VaultTimeoutError,
  type FetchLike,
  type VaultClient,
  type VaultSession,
} from "./vault-client";
import {
  type VaultConfigStore,
  type StoredVaultConfig,
} from "./vault-config-store";
import type { VaultIndexStore } from "./index-store";
import { VAULT_SECRET_BACKEND_ID } from "./index-store";
import { createValueCache, type ValueCache } from "./cache";

import {
  DEFAULT_VAULT_FOLDER,
  DEFAULT_VAULT_VALUE_KEY,
  vaultConfigForm,
} from "./vault-config-form";

/** Default read-through value cache TTL (capped lifetime for rotated values). */
const DEFAULT_VALUE_TTL_MS = 5 * 60 * 1000;

/**
 * After a request that Vault never answered, reads fail at once for this long.
 * Otherwise every check with a Vault secret waits out the full timeout and
 * together they use up the workers that unrelated checks need.
 */
const UNREACHABLE_PAUSE_MS = 10_000;

/** Page size for reading the whole hand-made index. */
const INDEX_PAGE_SIZE = 500;

export interface VaultBackendDeps {
  indexStore: VaultIndexStore;
  configStore: VaultConfigStore;
  /** Injectable fetch (defaults to global fetch) so tests use a fake Vault. */
  fetchImpl?: FetchLike;
  /** Read-through cache TTL in ms (default 5m). */
  valueTtlMs?: number;
  /** Injectable clock for deterministic session/cache expiry in tests. */
  now?: () => number;
  /** Limit of one Vault request in ms (default 10s). */
  requestTimeoutMs?: number;
}

/**
 * Everything that belongs to ONE stored config. It is replaced as a whole when
 * the config changes, so no session or value of an old address or credential
 * survives, whichever pod saved the change.
 */
interface VaultConnection {
  configKey: string;
  config: StoredVaultConfig;
  client: VaultClient;
  session?: VaultSession;
  /** A login on its way, shared by the reads that wait for it. */
  login?: Promise<VaultSession>;
  values: ValueCache;
  unreachable?: { untilMs: number; error: VaultTimeoutError };
}

/** The entries of a folder a `${{ secrets.NAME }}` reference can name (no folders). */
const secretNamesIn = (keys: string[]): string[] =>
  keys.filter((key) => SECRET_NAME_REGEX.test(key));

/**
 * Metadata of a secret found in the folder. Vault's listing has names only, and
 * asking for each secret's times would take one request per secret.
 */
const foundInVault = (name: string): SecretMetadata => ({
  id: name,
  name,
  description: null,
  hasValue: true,
  backend: VAULT_SECRET_BACKEND_ID,
  createdBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  timesUnknown: true,
});

/** A list of secret names is the largest thing Vault answers here. */
const MAX_VAULT_RESPONSE_BYTES = 8 * 1024 * 1024;

/** Plain code-unit order: the same on every pod, unlike a database collation. */
const byName = (a: SecretMetadata, b: SecretMetadata): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/**
 * HashiCorp Vault {@link SecretBackend}. Read-through: secrets are written in
 * Vault, never here. `${{ secrets.NAME }}` is the KV v2 secret `NAME` in the
 * configured folder, its value under the configured key; a row of the plugin's
 * own index overrides the place of a single name. `list` reads names only.
 */
export function createVaultBackend(deps: VaultBackendDeps): SecretBackend {
  const fetchImpl: FetchLike =
    deps.fetchImpl ??
    ((url, init) =>
      boundedFetch(url, init).then((answer) => {
        const r = withBoundedBody({
          response: answer,
          maxBytes: MAX_VAULT_RESPONSE_BYTES,
        });
        return {
          ok: r.ok,
          status: r.status,
          json: () => r.json(),
          text: () => r.text(),
        };
      }));
  const now = deps.now ?? (() => Date.now());

  const clientFor = (config: StoredVaultConfig): VaultClient =>
    createVaultClient({ config, fetchImpl, timeoutMs: deps.requestTimeoutMs });

  let connection: VaultConnection | undefined;

  /**
   * The connection of the CURRENT stored config. Read on every use: another pod
   * may have saved a new address or credential, and nothing announces that.
   */
  const connect = async (): Promise<VaultConnection> => {
    const config = await deps.configStore.load();
    if (!config) {
      throw new Error("Vault backend is not configured.");
    }
    // The whole config, credential included: replacing only the credential
    // must also end the old session. In memory only, never logged.
    const configKey = JSON.stringify(config);
    if (connection?.configKey !== configKey) {
      connection = {
        configKey,
        config,
        client: clientFor(config),
        values: createValueCache({
          ttlMs: deps.valueTtlMs ?? DEFAULT_VALUE_TTL_MS,
          now,
        }),
      };
    }
    return connection;
  };

  /** Sign in. The session in use is replaced only when that works. */
  const logIn = (conn: VaultConnection): Promise<VaultSession> => {
    conn.login ??= conn.client
      .login()
      .then((session) => {
        conn.session = session;
        return session;
      })
      .finally(() => {
        conn.login = undefined;
      });
    return conn.login;
  };

  const ensureSession = (conn: VaultConnection): Promise<VaultSession> =>
    conn.session && now() < conn.session.expiresAtMs
      ? Promise.resolve(conn.session)
      : logIn(conn);

  /**
   * A session to repeat a read with that `refused` was not allowed. Without one
   * the refusal stands, and other secrets stay readable with the session in
   * use: it may only lack the right to this one path.
   */
  const renewSession = async ({
    conn,
    used,
    refused,
  }: {
    conn: VaultConnection;
    used: VaultSession;
    refused: VaultStatusError;
  }): Promise<VaultSession> => {
    // Another read may have signed in again already.
    if (conn.session && conn.session !== used) return ensureSession(conn);
    try {
      return await logIn(conn);
    } catch (error) {
      throw error instanceof VaultTimeoutError ? error : refused;
    }
  };

  /**
   * Run one read with a valid session. Vault can end a session before its lease
   * (a revoked lease, a restored snapshot) and then answers 403, exactly as for
   * a path the policy forbids, so a 403 is retried once after a new login. A
   * static token has nothing to log in again with.
   */
  const withSession = async <T>({
    conn,
    read,
  }: {
    conn: VaultConnection;
    read: (clientToken: string) => Promise<T>;
  }): Promise<T> => {
    if (conn.unreachable && now() < conn.unreachable.untilMs) {
      throw conn.unreachable.error;
    }
    try {
      const session = await ensureSession(conn);
      try {
        return await read(session.clientToken);
      } catch (error) {
        if (
          !(error instanceof VaultStatusError) ||
          error.status !== 403 ||
          conn.config.authMethod === "token"
        ) {
          throw error;
        }
        const renewed = await renewSession({ conn, used: session, refused: error });
        return await read(renewed.clientToken);
      }
    } catch (error) {
      if (error instanceof VaultTimeoutError) {
        conn.unreachable = { untilMs: now() + UNREACHABLE_PAUSE_MS, error };
      }
      throw error;
    }
  };

  /** Every row of the hand-made index. */
  const listIndexed = async (): Promise<SecretMetadata[]> => {
    const all: SecretMetadata[] = [];
    let cursor: string | undefined;
    do {
      const page = await deps.indexStore.list({ cursor, limit: INDEX_PAGE_SIZE });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return all;
  };

  /**
   * Sign in with a config and look into its folder, so a wrong mount or a
   * missing right shows up here and not when a check needs the secret. Reports
   * status only, never a value.
   */
  const checkConfig = async (config: StoredVaultConfig) => {
    try {
      const client = clientFor(config);
      const { clientToken } = await client.login();
      const found = secretNamesIn(
        await client.listKvV2({ clientToken, folder: config.folder }),
      );
      return {
        ok: true,
        message: `Signed in to Vault. ${countLabel({ count: found.length, singular: "secret" })} found in ${config.mount}/${config.folder}.`,
      };
    } catch (error) {
      return { ok: false, message: extractErrorMessage(error) };
    }
  };

  /**
   * A validated form value merged with the stored credential (kept when
   * omitted). The stored credential only ever goes to the server and auth
   * method it was entered for, in a save and in a test.
   */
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
    const cleared = clearSecrets.includes("credential");
    // Refused at the credential field: it has to be entered again.
    await assertKeptSecretsStayWithDestination({
      schema,
      stored: existing,
      incoming: {
        ...parsed,
        ...(cleared ? { credential: SECRET_CLEAR_SENTINEL } : {}),
      },
      what: "Vault settings",
    });
    const credential = cleared
      ? undefined
      : (parsed.credential ?? existing?.credential);
    return {
      address: parsed.address,
      mount: parsed.mount,
      folder: parsed.folder,
      valueKey: parsed.valueKey,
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
      "Values stay in HashiCorp Vault.",
    icon: "ShieldCheck",
    // Read-through: Checkstack never writes to Vault.
    capabilities: {
      write: false,
      isDefault: false,
      versions: false,
      rotate: false,
    },

    async get({ name, signal }) {
      const conn = await connect();
      const cached = conn.values.get(name);
      if (cached !== undefined) return { value: cached };

      const indexed = await deps.indexStore.lookup(name);
      if (!indexed && !SECRET_NAME_REGEX.test(name)) return;
      const path = indexed?.vaultPath ?? `${conn.config.folder}/${name}`;
      const key = indexed?.vaultKey ?? conn.config.valueKey;

      let data: Record<string, unknown>;
      try {
        data = await withSession({
          conn,
          read: (clientToken) =>
            conn.client.readKvV2({ clientToken, path, signal }),
        });
      } catch (error) {
        // An index row says the secret exists; without one, it just does not.
        if (error instanceof VaultNotFoundError && !indexed) return;
        throw error;
      }
      const raw = data[key];
      if (raw === undefined) {
        throw new Error(
          `The Vault secret "${name}" has no key "${key}" at ${conn.config.mount}/${path}.`,
        );
      }
      const value = typeof raw === "string" ? raw : JSON.stringify(raw);
      conn.values.set(name, value);
      return { value };
    },

    async list({ cursor, limit, signal }) {
      const indexed = await listIndexed();
      const names = new Set(indexed.map((item) => item.name));
      // An installed but never configured Vault holds nothing.
      const configured = (await deps.configStore.load()) !== undefined;
      const found: string[] = [];
      if (configured) {
        const conn = await connect();
        found.push(
          ...secretNamesIn(
            await withSession({
              conn,
              read: (clientToken) =>
                conn.client.listKvV2({
                  clientToken,
                  folder: conn.config.folder,
                  signal,
                }),
            }),
          ),
        );
      }
      const rest = [
        ...indexed,
        ...found.filter((name) => !names.has(name)).map((name) => foundInVault(name)),
      ]
        .toSorted(byName)
        .filter((item) => cursor === undefined || item.name > cursor);
      const items = rest.slice(0, limit);
      return {
        items,
        ...(rest.length > limit ? { nextCursor: items.at(-1)?.name } : {}),
      };
    },

    dispose() {
      // Drop the client, session and values so nothing outlives the plugin.
      connection = undefined;
    },

    async testConnection() {
      const config = await deps.configStore.load();
      return config
        ? checkConfig(config)
        : { ok: false, message: "Vault backend is not configured." };
    },

    connection: {
      form: vaultConfigForm,

      async configure({ values, clearSecrets }): Promise<void> {
        await deps.configStore.save(
          await mergeConfig({ values, clearSecrets }),
        );
      },

      async load(): Promise<SecretsBackendConfigValues | undefined> {
        const redacted = await deps.configStore.loadRedacted();
        if (!redacted?.address || !redacted.authMethod) return undefined;
        const full = await deps.configStore.load();
        const values: Record<string, unknown> = {
          address: redacted.address,
          mount: redacted.mount ?? "secret",
          folder: redacted.folder ?? DEFAULT_VAULT_FOLDER,
          valueKey: redacted.valueKey ?? DEFAULT_VAULT_VALUE_KEY,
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
        try {
          return await checkConfig(await mergeConfig({ values }));
        } catch (error) {
          return { ok: false, message: extractErrorMessage(error) };
        }
      },
    },
  };
}
