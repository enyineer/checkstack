import { describe, it, expect } from "bun:test";
import { createVaultBackend } from "./vault-backend";
import { createVaultFake } from "./vault-fake";
import { vaultConfigForm } from "./vault-config-form";
import type { VaultIndexStore, SecretIndexRow } from "./index-store";
import { toSecretMetadata, VAULT_SECRET_BACKEND_ID } from "./index-store";
import {
  storedVaultConfigSchema,
  type StoredVaultConfig,
  type VaultConfigStore,
} from "./vault-config-store";

const ADDRESS = "https://vault.example.com";

/** In-memory index store. */
function fakeIndexStore(
  rows: Array<Pick<SecretIndexRow, "name" | "vaultPath" | "vaultKey">>,
): VaultIndexStore {
  const full: SecretIndexRow[] = rows.map((r, i) => ({
    id: `id-${i}`,
    name: r.name,
    vaultPath: r.vaultPath,
    vaultKey: r.vaultKey,
    description: null,
    createdBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  return {
    lookup: async (name) => full.find((r) => r.name === name),
    list: async ({ cursor, limit }) => {
      const sorted = full
        .filter((r) => cursor === undefined || r.name > cursor)
        .toSorted((a, b) => a.name.localeCompare(b.name));
      const page = sorted.slice(0, limit);
      return {
        items: page.map(toSecretMetadata),
        ...(sorted.length > limit ? { nextCursor: page.at(-1)?.name } : {}),
      };
    },
    upsert: async () => {},
    remove: async () => {},
  };
}

/** In-memory config store seeded with a config. */
function fakeConfigStore(initial?: StoredVaultConfig): VaultConfigStore {
  let cfg = initial;
  return {
    load: async () => cfg,
    loadRedacted: async () => {
      if (!cfg) return undefined;
      const { credential: _omit, ...rest } = cfg;
      return rest;
    },
    save: async (c) => {
      cfg = c;
    },
  };
}

const tokenConfig: StoredVaultConfig = {
  address: ADDRESS,
  mount: "secret",
  authMethod: "token",
  folder: "checkstack",
  valueKey: "value",
  credential: "s.real-token",
};

describe("VaultBackend.get", () => {
  it("resolves a value via the index → KV v2 read", async () => {
    const { fetchImpl, kvReadCount } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv: { "myapp/db": { password: "p@ssw0rd", user: "admin" } },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([
        { name: "db_pass", vaultPath: "myapp/db", vaultKey: "password" },
      ]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
    });

    expect((await backend.get({ name: "db_pass" }))?.value).toBe("p@ssw0rd");
    expect(kvReadCount()).toBe(1);
  });

  it("returns undefined for a name not in the index", async () => {
    const { fetchImpl } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv: {},
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
    });
    expect(await backend.get({ name: "absent" })).toBeUndefined();
  });

  it("caches a resolved value (no second KV read before TTL)", async () => {
    let t = 0;
    const { fetchImpl, kvReadCount } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv: { "myapp/db": { password: "v1" } },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([
        { name: "db_pass", vaultPath: "myapp/db", vaultKey: "password" },
      ]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
      valueTtlMs: 1000,
      now: () => t,
    });

    expect((await backend.get({ name: "db_pass" }))?.value).toBe("v1");
    t = 500; // within TTL
    expect((await backend.get({ name: "db_pass" }))?.value).toBe("v1");
    expect(kvReadCount()).toBe(1); // cache hit, no second read
  });

  it("re-reads after the TTL expires (values rotate)", async () => {
    let t = 0;
    const kv = { "myapp/db": { password: "v1" } as Record<string, unknown> };
    const { fetchImpl, kvReadCount } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv,
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([
        { name: "db_pass", vaultPath: "myapp/db", vaultKey: "password" },
      ]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
      valueTtlMs: 1000,
      now: () => t,
    });

    expect((await backend.get({ name: "db_pass" }))?.value).toBe("v1");
    // Rotate the value in Vault and advance past the TTL.
    kv["myapp/db"] = { password: "v2" };
    t = 1000;
    expect((await backend.get({ name: "db_pass" }))?.value).toBe("v2");
    expect(kvReadCount()).toBe(2);
  });
});

describe("VaultBackend.list (no-value-leak)", () => {
  it("returns index metadata only, never values", async () => {
    const { fetchImpl } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv: { "myapp/db": { password: "should-never-appear" } },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([
        { name: "db_pass", vaultPath: "myapp/db", vaultKey: "password" },
      ]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
    });
    const { items: meta } = await backend.list({ limit: 10 });
    expect(meta).toHaveLength(1);
    expect(meta[0].name).toBe("db_pass");
    expect(meta[0].backend).toBe(VAULT_SECRET_BACKEND_ID);
    const serialized = JSON.stringify(meta);
    expect(serialized).not.toContain("should-never-appear");
    expect("value" in meta[0]).toBe(false);
  });
});

describe("VaultBackend.test", () => {
  it("reports ok on valid auth", async () => {
    const { fetchImpl } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
      kv: { "checkstack/DB": { value: "x" } },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
    });
    expect(await backend.testConnection!()).toEqual({
      ok: true,
      message: "Signed in to Vault. 1 secret found in secret/checkstack.",
    });
  });

  it("reports a clear failure on bad auth", async () => {
    const { fetchImpl } = createVaultFake({
      address: ADDRESS,
      validToken: "s.real-token",
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore({ ...tokenConfig, credential: "WRONG" }),
      fetchImpl,
    });
    const result = await backend.testConnection!();
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/lookup failed/);
  });

  it("reports failure when not configured", async () => {
    const { fetchImpl } = createVaultFake({ address: ADDRESS });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(undefined),
      fetchImpl,
    });
    const result = await backend.testConnection!();
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/not configured/);
  });
});

describe("VaultBackend config (form, configure, load, testDraft)", () => {
  it("persists config, keeps the credential write-only, and reports it as stored", async () => {
    const store = fakeConfigStore(undefined);
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: store,
      fetchImpl: createVaultFake({ address: ADDRESS }).fetchImpl,
    });

    await backend.connection!.configure({
      values: {
        address: ADDRESS,
        mount: "secret",
        authMethod: "approle",
        role: "role-1",
        credential: "secret-1",
      },
      clearSecrets: [],
    });

    const loaded = await backend.connection!.load();
    expect(loaded).toEqual({
      values: {
        address: ADDRESS,
        mount: "secret",
        folder: "checkstack",
        valueKey: "value",
        authMethod: "approle",
        role: "role-1",
      },
      storedSecretFields: ["credential"],
    });
    // The loaded config must never carry the credential.
    expect(JSON.stringify(loaded)).not.toContain("secret-1");
  });

  it("keeps the existing credential when omitted and clears it on request", async () => {
    const store = fakeConfigStore({ ...tokenConfig, credential: "s.keep-me" });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: store,
      fetchImpl: createVaultFake({ address: ADDRESS }).fetchImpl,
    });
    await backend.connection!.configure({
      values: { address: ADDRESS, mount: "kv", authMethod: "token" },
      clearSecrets: [],
    });
    expect((await store.load())?.credential).toBe("s.keep-me");
    expect((await store.load())?.mount).toBe("kv");

    await backend.connection!.configure({
      values: { address: ADDRESS, mount: "kv", authMethod: "token" },
      clearSecrets: ["credential"],
    });
    expect((await store.load())?.credential).toBeUndefined();
    expect((await backend.connection!.load())?.storedSecretFields).toEqual([]);
  });

  it("tests a draft without saving it, using the stored credential when omitted", async () => {
    const store = fakeConfigStore(tokenConfig);
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: store,
      fetchImpl: createVaultFake({
        address: ADDRESS,
        validToken: "s.real-token",
      }).fetchImpl,
    });
    const kept = await backend.connection!.testConnection!({
      values: { address: ADDRESS, folder: "other", authMethod: "token" },
    });
    expect(kept.ok).toBe(true);
    const wrong = await backend.connection!.testConnection!({
      values: { address: ADDRESS, authMethod: "token", credential: "s.wrong" },
    });
    expect(wrong.ok).toBe(false);
    expect((await store.load())?.folder).toBe("checkstack");
  });
});

describe("Vault credential length", () => {
  it("stores every credential the form accepts", () => {
    const credential = "a".repeat(20_000);
    expect(
      vaultConfigForm.schema.shape.credential.safeParse(credential).success,
    ).toBe(true);
    expect(
      storedVaultConfigSchema.shape.credential.safeParse(credential).success,
    ).toBe(true);
  });
});

describe("vaultConfigForm", () => {
  it("labels every field, hides the role for token auth and keeps the credential secret", () => {
    const json = vaultConfigForm.toJsonSchema() as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const [key, property] of Object.entries(json.properties)) {
      expect({ key, title: typeof property.title }).toEqual({
        key,
        title: "string",
      });
    }
    expect(json.properties.credential?.["x-secret"]).toBe(true);
    expect(json.properties.role?.["x-hidden-when"]).toEqual({
      authMethod: ["token"],
    });
    expect(json.properties.authMethod?.["x-enum-labels"]).toBeDefined();
  });

  it("accepts a valid draft and reports every issue of an invalid one", () => {
    expect(
      vaultConfigForm.schema.safeParse({
        address: ADDRESS,
        authMethod: "token",
      }).success,
    ).toBe(true);
    const invalid = vaultConfigForm.schema.safeParse({
      address: "nope",
      authMethod: "kerberos",
    });
    expect(
      invalid.error?.issues.map((issue) => issue.path.join(".")).toSorted(),
    ).toEqual(["address", "authMethod"]);
  });
});

describe("VaultBackend: secrets found by name in the folder", () => {
  const kv = {
    "checkstack/DB_PASSWORD": { value: "p@ss" },
    "checkstack/other-key": { password: "x" },
    "checkstack/team/NESTED": { value: "n" },
    "legacy/db": { password: "old" },
  };
  const setup = (config: Partial<StoredVaultConfig> = {}) => {
    const fake = createVaultFake({ address: ADDRESS, validToken: "s.real-token", kv });
    return {
      fake,
      backend: createVaultBackend({
        indexStore: fakeIndexStore([
          { name: "LEGACY", vaultPath: "legacy/db", vaultKey: "password" },
        ]),
        configStore: fakeConfigStore({ ...tokenConfig, ...config }),
        fetchImpl: fake.fetchImpl,
      }),
    };
  };

  it("resolves a name without any index row", async () => {
    const { backend } = setup();
    expect(await backend.get({ name: "DB_PASSWORD" })).toEqual({ value: "p@ss" });
    expect(await backend.get({ name: "NOT_THERE" })).toBeUndefined();
    // A row of the index still decides the place of its own name.
    expect(await backend.get({ name: "LEGACY" })).toEqual({ value: "old" });
  });

  it("reads the configured key and says when it is missing", async () => {
    const { backend } = setup();
    await expect(backend.get({ name: "other-key" })).rejects.toThrow(
      'has no key "value" at secret/checkstack/other-key',
    );
    const custom = setup({ valueKey: "password" });
    expect(await custom.backend.get({ name: "other-key" })).toEqual({ value: "x" });
  });

  it("never asks Vault for a name that is no secret name", async () => {
    const { backend, fake } = setup();
    expect(await backend.get({ name: "../../sys/seal" })).toBeUndefined();
    expect(fake.requests).toEqual([]);
  });

  it("lists index rows and folder secrets as one paged, sorted list", async () => {
    const { backend } = setup();
    const first = await backend.list({ limit: 2 });
    expect(first.items.map((item) => item.name)).toEqual(["DB_PASSWORD", "LEGACY"]);
    expect(first.items.map((item) => item.timesUnknown)).toEqual([true, undefined]);
    const second = await backend.list({ limit: 2, cursor: first.nextCursor });
    expect(second.items.map((item) => item.name)).toEqual(["other-key"]);
    expect(second.nextCursor).toBeUndefined();
  });

  it("holds nothing while it is installed but not configured", async () => {
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(undefined),
      fetchImpl: createVaultFake({ address: ADDRESS }).fetchImpl,
    });
    expect(await backend.list({ limit: 5 })).toEqual({ items: [] });
  });

  it("fails the list instead of returning an empty one when Vault refuses", async () => {
    const { backend } = setup({ credential: "s.wrong" });
    await expect(backend.list({ limit: 5 })).rejects.toThrow("status 403");
  });
});

describe("VaultBackend: sessions", () => {
  const kv = { "checkstack/A": { value: "a" }, "checkstack/B": { value: "b" } };
  const approle = {
    ...tokenConfig,
    authMethod: "approle",
    role: "role-1",
    credential: "secret-1",
  } satisfies StoredVaultConfig;

  it("uses a rotated credential on a pod that did not save it", async () => {
    const fake = createVaultFake({ address: ADDRESS, validToken: "old", kv: { ...kv } });
    const configStore = fakeConfigStore({ ...tokenConfig, credential: "old" });
    const pod = () =>
      createVaultBackend({
        indexStore: fakeIndexStore([]),
        configStore,
        fetchImpl: fake.fetchImpl,
      });
    const [a, b] = [pod(), pod()];
    expect((await b.get({ name: "A" }))?.value).toBe("a");

    await a.connection!.configure({
      values: { address: ADDRESS, authMethod: "token", credential: "new" },
      clearSecrets: [],
    });
    fake.options.validToken = "new";
    fake.options.kv!["checkstack/A"] = { value: "a2" };

    expect((await b.testConnection!()).ok).toBe(true);
    expect((await b.get({ name: "B" }))?.value).toBe("b");
    // Values read with the old config are gone too.
    expect((await b.get({ name: "A" }))?.value).toBe("a2");
  });

  it("signs in again once when Vault ended the session early", async () => {
    const fake = createVaultFake({
      address: ADDRESS,
      approle: { roleId: "role-1", secretId: "secret-1" },
      kv,
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(approle),
      fetchImpl: fake.fetchImpl,
      valueTtlMs: 0,
    });
    await backend.get({ name: "A" });
    fake.revokeSessions();
    const values = await Promise.all([
      backend.get({ name: "A" }),
      backend.get({ name: "B" }),
    ]);
    expect(values.map((secret) => secret?.value)).toEqual(["a", "b"]);
    expect(fake.loginCount()).toBe(2);
  });

  it("keeps a working session when a refused path cannot be fixed by signing in", async () => {
    const fake = createVaultFake({
      address: ADDRESS,
      approle: { roleId: "role-1", secretId: "secret-1" },
      kv: { "checkstack/A": { value: "1" }, "checkstack/B": { value: "2" } },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(approle),
      fetchImpl: async (url, init) => {
        const answer = await fake.fetchImpl(url, init);
        return url.includes("/metadata/") ? { ...answer, ok: false, status: 403 } : answer;
      },
    });
    expect((await backend.get({ name: "A" }))?.value).toBe("1");
    // Vault takes no new sign-in, but the session it gave out still works.
    fake.options.approle = undefined;
    await expect(backend.list({ limit: 5 })).rejects.toThrow("status 403");
    expect((await backend.get({ name: "B" }))?.value).toBe("2");
  });

  it("reports a 403 that a new session does not fix, after one retry", async () => {
    const fake = createVaultFake({
      address: ADDRESS,
      approle: { roleId: "role-1", secretId: "secret-1" },
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(approle),
      fetchImpl: async (url, init) => {
        const answer = await fake.fetchImpl(url, init);
        return url.includes("/data/") ? { ...answer, ok: false, status: 403 } : answer;
      },
    });
    await expect(backend.get({ name: "A" })).rejects.toThrow("status 403");
    expect(fake.loginCount()).toBe(2);
  });

  it("fails fast for a while after a request that Vault never answered", async () => {
    let time = 0;
    let calls = 0;
    const fake = createVaultFake({ address: ADDRESS, validToken: "s.real-token", kv });
    let hangs = true;
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl: (url, init) => {
        calls++;
        if (!hangs) return fake.fetchImpl(url, init);
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        });
      },
      requestTimeoutMs: 20,
      now: () => time,
    });
    await expect(backend.get({ name: "A" })).rejects.toThrow("did not answer");
    await expect(backend.get({ name: "B" })).rejects.toThrow("did not answer");
    expect(calls).toBe(1);
    hangs = false;
    time = 10_000;
    expect((await backend.get({ name: "A" }))?.value).toBe("a");
  });
});

describe("VaultBackend: the stored credential stays with its server", () => {
  const setup = (stored: StoredVaultConfig = tokenConfig) => {
    const sent: string[] = [];
    const store = fakeConfigStore(stored);
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: store,
      fetchImpl: async (url) => {
        sent.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { keys: [] } }),
          text: async () => "",
        };
      },
    });
    return { sent, store, connection: backend.connection! };
  };
  const base = { address: ADDRESS, authMethod: "token" };

  it("neither tests nor saves another server, namespace or sign-in without it", async () => {
    for (const change of [
      { address: "https://elsewhere.example" },
      { namespace: "team" },
      { authMethod: "approle", role: "r" },
      { authMount: "custom" },
    ]) {
      const { sent, store, connection } = setup();
      const values = { ...base, ...change };
      const tested = await connection.testConnection!({ values });
      expect(tested).toMatchObject({ ok: false });
      expect(tested.message).toContain("credential: Enter this again.");
      // The form shows a refused save at the credential field.
      await expect(
        connection.configure({ values, clearSecrets: [] }),
      ).rejects.toMatchObject({ data: { issues: [{ path: ["credential"] }] } });
      expect(sent).toEqual([]);
      expect(await store.load()).toEqual(tokenConfig);
    }
  });

  it("accepts the same credential typed again, or a cleared one", async () => {
    const { store, connection } = setup();
    const values = { ...base, address: "https://moved.example" };
    await connection.configure({
      values: { ...values, credential: "s.real-token" },
      clearSecrets: [],
    });
    expect((await store.load())?.address).toBe("https://moved.example");
    await connection.configure({
      values: { ...base, address: "https://again.example" },
      clearSecrets: ["credential"],
    });
    expect((await store.load())?.credential).toBeUndefined();
  });
});

describe("Vault connection settings", () => {
  it("refuses a folder that leaves the mount and keeps the field hints", () => {
    const parse = (folder: string) =>
      vaultConfigForm.schema.safeParse({ address: ADDRESS, authMethod: "token", folder })
        .success;
    expect(["checkstack", "apps/prod.eu/x_1"].map((folder) => parse(folder))).toEqual([true, true]);
    expect(["", "/a", "a/", "a//b", "../sys", "a/../b", "a?b"].some((folder) => parse(folder))).toBe(false);
    const json = vaultConfigForm.toJsonSchema() as {
      properties: Record<string, Record<string, unknown>>;
    };
    const destinations = Object.entries(json.properties)
      .filter(([, property]) => property["x-destination"] === true)
      .map(([key]) => key);
    expect(destinations.toSorted()).toEqual(["address", "authMethod", "authMount", "namespace"]);
  });

  it("reads a config saved before the folder existed with the defaults", () => {
    const stored = storedVaultConfigSchema.parse({ address: ADDRESS, authMethod: "token" });
    expect(stored).toMatchObject({ folder: "checkstack", valueKey: "value" });
  });
});
