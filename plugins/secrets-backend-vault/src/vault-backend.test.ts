import { describe, it, expect } from "bun:test";
import { createVaultBackend } from "./vault-backend";
import { createVaultFake } from "./vault-fake";
import { vaultConfigForm } from "./vault-config-form";
import type { VaultIndexStore, SecretIndexRow } from "./index-store";
import { toSecretMetadata, VAULT_SECRET_BACKEND_ID } from "./index-store";
import type { VaultConfigStore, StoredVaultConfig } from "./vault-config-store";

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
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: fakeConfigStore(tokenConfig),
      fetchImpl,
    });
    expect(await backend.testConnection!()).toEqual({
      ok: true,
      message: "Vault authentication succeeded.",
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
        authMethod: "approle",
        role: "role-1",
      },
      storedSecretFields: ["credential"],
    });
    // The loaded config must never carry the credential.
    expect(JSON.stringify(loaded)).not.toContain("secret-1");
  });

  it("keeps the existing credential when omitted and clears it on request", async () => {
    const store = fakeConfigStore({
      address: ADDRESS,
      mount: "secret",
      authMethod: "token",
      credential: "s.keep-me",
    });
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
    const store = fakeConfigStore({
      address: ADDRESS,
      mount: "secret",
      authMethod: "token",
      credential: "s.real-token",
    });
    const backend = createVaultBackend({
      indexStore: fakeIndexStore([]),
      configStore: store,
      fetchImpl: createVaultFake({
        address: ADDRESS,
        validToken: "s.real-token",
      }).fetchImpl,
    });
    const kept = await backend.connection!.testConnection!({
      values: { address: ADDRESS, mount: "other", authMethod: "token" },
    });
    expect(kept.ok).toBe(true);
    const wrong = await backend.connection!.testConnection!({
      values: { address: ADDRESS, authMethod: "token", credential: "s.wrong" },
    });
    expect(wrong.ok).toBe(false);
    expect((await store.load())?.mount).toBe("secret");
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
