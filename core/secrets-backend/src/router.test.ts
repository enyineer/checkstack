import { describe, it, expect } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createSecretsRouter } from "./router";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { createFakeSecretBackend, TEST_PLUGIN_ID, testBackendId } from "./testing/fake-backend";
import { z } from "zod";
import { SECRET_CLEAR_SENTINEL, defineForm, field, testPluginMetadata } from "@checkstack/common";

const mockUser = {
  type: "user" as const,
  id: "test-user",
  accessRules: ["*"],
  roles: ["admin"],
};

const LOCAL_ID = testBackendId("local");
const VAULT_ID = testBackendId("vault");

/** Fully writable backend (local): implements both `set` and `delete`. */
function localBackend(): SecretBackend {
  return createFakeSecretBackend({ localId: "local", label: "Local", isDefault: true });
}

/** Read-through backend (vault): implements neither `set` nor `delete`. */
function vaultBackend(): SecretBackend {
  return createFakeSecretBackend({ localId: "vault", label: "External store", write: false });
}

function makeRouter(active: string, backends: SecretBackend[]) {
  const registry = createSecretBackendRegistry();
  for (const b of backends) registry.register({ backend: b, owner: { pluginId: TEST_PLUGIN_ID } });
  return createSecretsRouter({
    backends: registry,
    getActiveBackendId: async () => active,
    setActiveBackendId: async () => {},
    emitChanged: async () => {},
    recordLifecycle: async () => {},
  });
}

describe("getBackendConfig — writable capability flag", () => {
  it("reports writable: true when the local backend is active", async () => {
    const router = makeRouter(LOCAL_ID, [localBackend(), vaultBackend()]);
    const context = createMockRpcContext({ user: mockUser });

    const dto = await call(router.getBackendConfig, undefined, { context });

    expect(dto.activeBackend).toBe(LOCAL_ID);
    expect(dto.writable).toBe(true);
  });

  it("reports writable: false when a read-through (Vault) backend is active", async () => {
    const router = makeRouter(VAULT_ID, [localBackend(), vaultBackend()]);
    const context = createMockRpcContext({ user: mockUser });

    const dto = await call(router.getBackendConfig, undefined, { context });

    expect(dto.activeBackend).toBe(VAULT_ID);
    expect(dto.writable).toBe(false);
  });

  it("reports writable: false when the active backend is unresolved", async () => {
    // Active id points at a backend that is not registered.
    const router = makeRouter("missing", [localBackend()]);
    const context = createMockRpcContext({ user: mockUser });

    const dto = await call(router.getBackendConfig, undefined, { context });

    expect(dto.writable).toBe(false);
  });
});

/** External backend with a connection form and a stored config. */
const externalForm = defineForm(
  z.object({
    address: field.text({ label: "Address", format: "url", destination: true }),
    mount: field.text({ label: "Mount" }).default("secret"),
    credential: field.secret({ label: "Credential" }).optional(),
  }),
);

function externalWithConfig(stored?: Record<string, unknown>) {
  const configured: Array<{ values: Record<string, unknown>; clearSecrets: string[] }> = [];
  const backend: SecretBackend = {
    ...vaultBackend(),
    connection: {
      form: externalForm,
      configure: async (input) => {
        configured.push(input);
      },
      load: async () =>
        stored ? { values: stored, storedSecretFields: ["credential"] } : undefined,
      testConnection: async ({ values }) => ({
        ok: values.address === "https://reachable.example",
        message: "checked",
      }),
    },
  };
  return { backend, configured };
}

const STORED = { address: "https://vault.internal.example:8200", mount: "kv-prod" };
const SAME = { address: STORED.address };

const managerContext = () =>
  createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "secrets" }),
    user: {
      type: "user",
      id: "secrets-admin",
      accessRules: ["secrets.secret.read", "secrets.secret.manage"],
    },
  });

describe("getBackendConfig — backends and connection values", () => {
  it("lists every backend with its label, writability and config form", async () => {
    const router = makeRouter(LOCAL_ID, [localBackend(), externalWithConfig(STORED).backend]);
    const dto = await call(router.getBackendConfig, undefined, { context: managerContext() });
    expect(
      dto.backends.map(({ id, label, writable, configured }) => ({ id, label, writable, configured })),
    ).toEqual([
      { id: LOCAL_ID, label: "Local", writable: true, configured: true },
      { id: VAULT_ID, label: "External store", writable: false, configured: true },
    ]);
    expect(dto.backends[0]?.configSchema).toBeUndefined();
    expect(dto.backends[1]?.configSchema).toHaveProperty("properties.credential.x-secret", true);
  });

  it("returns the stored connection values (never a secret) to a secrets manager", async () => {
    const router = makeRouter(VAULT_ID, [externalWithConfig(STORED).backend]);
    const dto = await call(router.getBackendConfig, undefined, { context: managerContext() });
    expect(dto.configs?.[VAULT_ID]).toEqual({ values: STORED, storedSecretFields: ["credential"] });
  });

  it("strips the connection values for a read-only caller but keeps the flags", async () => {
    const router = makeRouter(VAULT_ID, [externalWithConfig(STORED).backend]);
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "secrets" }),
      user: {
        type: "user",
        id: "reader",
        accessRules: ["secrets.secret.read"],
      },
    });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.configs).toBeUndefined();
    // Everyone may know whether the backend is configured, nothing more.
    expect(dto.backends[0]?.configured).toBe(true);
    expect(dto.activeBackend).toBe(VAULT_ID);
    expect(dto.writable).toBe(false);
    expect(JSON.stringify(dto)).not.toContain("vault.internal.example");
  });

  it("returns the connection values to wildcard admins", async () => {
    const router = makeRouter(VAULT_ID, [externalWithConfig(STORED).backend]);
    const context = createMockRpcContext({ user: mockUser });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.configs?.[VAULT_ID]?.values.mount).toBe("kv-prod");
  });
});

describe("setBackendConfig — validated against the backend's form", () => {
  it("stores a valid config: kept, replaced and cleared secrets", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const router = makeRouter(LOCAL_ID, [localBackend(), backend]);
    const context = createMockRpcContext({ user: mockUser });
    await call(
      router.setBackendConfig,
      { activeBackend: VAULT_ID, config: { ...SAME, credential: "" } },
      { context },
    );
    await call(
      router.setBackendConfig,
      { activeBackend: VAULT_ID, config: { address: "https://v.example", credential: "s.new" } },
      { context },
    );
    await call(
      router.setBackendConfig,
      {
        activeBackend: VAULT_ID,
        config: { address: "https://v.example", credential: SECRET_CLEAR_SENTINEL },
      },
      { context },
    );
    expect(configured).toEqual([
      { values: { ...SAME, mount: "secret" }, clearSecrets: [] },
      { values: { address: "https://v.example", mount: "secret", credential: "s.new" }, clearSecrets: [] },
      { values: { address: "https://v.example", mount: "secret" }, clearSecrets: ["credential"] },
    ]);
  });

  it("asks for the credential again when a save or a test names another address", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const tested: unknown[] = [];
    const connection = backend.connection!;
    const router = makeRouter(LOCAL_ID, [
      localBackend(),
      {
        ...backend,
        connection: {
          ...connection,
          testConnection: async (input) => {
            tested.push(input);
            return { ok: true, message: "checked" };
          },
        },
      },
    ]);
    // Even a wildcard admin: nobody may read the credential, so nobody may send it on.
    const context = createMockRpcContext({ user: mockUser });
    const config = { address: "https://elsewhere.example" };
    for (const attempt of [
      () => call(router.setBackendConfig, { activeBackend: VAULT_ID, config }, { context }),
      () => call(router.testBackend, { backend: VAULT_ID, config }, { context }),
    ]) {
      const error = await attempt().catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        code: "BAD_REQUEST",
        data: {
          code: "CONFIG_VALIDATION",
          issues: [
            {
              path: ["credential"],
              message:
                "Re-enter credential when changing address. A stored secret is not sent to a new address without it.",
            },
          ],
        },
      });
    }
    expect({ configured, tested }).toEqual({ configured: [], tested: [] });
  });

  it("rejects an invalid config with every issue mapped to its field", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const router = makeRouter(LOCAL_ID, [localBackend(), backend]);
    const context = createMockRpcContext({ user: mockUser });
    const error = await call(
      router.setBackendConfig,
      { activeBackend: VAULT_ID, config: { address: "not a url", mount: 5 } },
      { context },
    ).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      data: { code: "CONFIG_VALIDATION" },
    });
    const issues = (error as { data: { issues: { path: string[] }[] } }).data.issues;
    expect(issues.map((issue) => issue.path.join(".")).toSorted()).toEqual(["address", "mount"]);
    expect(configured).toEqual([]);
  });

  it("refuses to activate a configurable backend that was never configured", async () => {
    const router = makeRouter(LOCAL_ID, [localBackend(), externalWithConfig().backend]);
    const context = createMockRpcContext({ user: mockUser });
    await expect(
      call(router.setBackendConfig, { activeBackend: VAULT_ID }, { context }),
    ).rejects.toThrow(/not configured yet/);
  });

  it("refuses a config for a backend with nothing to configure", async () => {
    const router = makeRouter(LOCAL_ID, [localBackend()]);
    const context = createMockRpcContext({ user: mockUser });
    await expect(
      call(router.setBackendConfig, { activeBackend: LOCAL_ID, config: { a: 1 } }, { context }),
    ).rejects.toThrow(/nothing to configure/);
  });
});

describe("testBackend — dry run of a draft config", () => {
  it("validates and tests the draft without saving or recording it", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const saved: unknown[] = [];
    const registry = createSecretBackendRegistry();
    registry.register({ backend, owner: { pluginId: TEST_PLUGIN_ID } });
    const router = createSecretsRouter({
      backends: registry,
      getActiveBackendId: async () => VAULT_ID,
      setActiveBackendId: async () => {},
      emitChanged: async () => {},
    recordLifecycle: async () => {},
      lastCheckStore: { load: async () => undefined, save: async (input) => void saved.push(input) },
    });
    const context = createMockRpcContext({ user: mockUser });
    const ok = await call(
      router.testBackend,
      { backend: VAULT_ID, config: { address: "https://reachable.example", credential: "s.new" } },
      { context },
    );
    expect(ok).toMatchObject({ ok: true, message: "checked" });
    expect(typeof ok.durationMs).toBe("number");
    const invalid = await call(
      router.testBackend,
      { backend: VAULT_ID, config: { address: "nope" } },
      { context },
    ).catch((caught: unknown) => caught);
    expect(invalid).toMatchObject({ data: { code: "CONFIG_VALIDATION" } });
    expect(configured).toEqual([]);
    expect(saved).toEqual([]);
  });
});

describe("testBackend - active backend check", () => {
  function routerWith({ test }: { test?: SecretBackend["testConnection"] }) {
    const saved: unknown[] = [];
    const registry = createSecretBackendRegistry();
    registry.register({
      backend: { ...vaultBackend(), ...(test ? { testConnection: test } : {}) },
      owner: { pluginId: TEST_PLUGIN_ID },
    });
    const router = createSecretsRouter({
      backends: registry,
      getActiveBackendId: async () => VAULT_ID,
      setActiveBackendId: async () => {},
      emitChanged: async () => {},
    recordLifecycle: async () => {},
      lastCheckStore: { load: async () => undefined, save: async (input) => void saved.push(input) },
    });
    return { router, saved };
  }
  const context = () => createMockRpcContext({ user: mockUser });

  it("returns an ok result with a measured duration and records lastCheck as before", async () => {
    const { router, saved } = routerWith({ test: async () => ({ ok: true, message: "Reachable." }) });
    const result = await call(router.testBackend, {}, { context: context() });
    expect(result).toMatchObject({ ok: true, message: "Reachable." });
    expect(typeof result.durationMs).toBe("number");
    expect(saved).toHaveLength(1);
    expect(Object.keys(saved[0] as object).toSorted()).toEqual(["backend", "checkedAt", "message", "ok"]);
  });

  it("names a connectivity-free backend by its label, never its plugin-defined id", async () => {
    const { router } = routerWith({});
    const result = await call(router.testBackend, {}, { context: context() });
    expect(result).toMatchObject({ ok: true, message: "External store is ready. It needs no connection." });
    expect(result.message).not.toContain(VAULT_ID);
  });

  it("returns a failed outcome unchanged", async () => {
    const { router } = routerWith({ test: async () => ({ ok: false, message: "Denied.", details: "403" }) });
    const result = await call(router.testBackend, {}, { context: context() });
    expect(result).toMatchObject({ ok: false, message: "Denied.", details: "403" });
  });

  it("turns a thrown error into a failed result and still records it", async () => {
    const { router, saved } = routerWith({
      test: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    });
    const result = await call(router.testBackend, {}, { context: context() });
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Connection refused.");
    expect(result.details).toContain("ECONNREFUSED");
    expect(saved).toMatchObject([{ backend: VAULT_ID, ok: false }]);
  });
});
