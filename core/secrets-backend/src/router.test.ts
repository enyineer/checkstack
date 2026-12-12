import { describe, it, expect } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createSecretsRouter } from "./router";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import type { SecretBackend } from "./secret-backend";
import { z } from "zod";
import { SECRET_CLEAR_SENTINEL, defineForm, field } from "@checkstack/common";

const mockUser = {
  type: "user" as const,
  id: "test-user",
  accessRules: ["*"],
  roles: ["admin"],
};

/** Fully writable backend (local): implements both `set` and `delete`. */
function localBackend(): SecretBackend {
  return {
    id: "local",
    label: "Local",
    get: async () => undefined,
    set: async () => {},
    delete: async () => {},
    list: async () => [],
  };
}

/** Read-through backend (vault): implements neither `set` nor `delete`. */
function vaultBackend(): SecretBackend {
  return {
    id: "vault",
    label: "External store",
    get: async () => undefined,
    list: async () => [],
  };
}

function makeRouter(active: string, backends: SecretBackend[]) {
  const registry = createSecretBackendRegistry();
  for (const b of backends) registry.register(b);
  return createSecretsRouter({
    backends: registry,
    getActiveBackendId: async () => active,
    setActiveBackendId: async () => {},
    emitChanged: async () => {},
  });
}

describe("getBackendConfig — writable capability flag", () => {
  it("reports writable: true when the local backend is active", async () => {
    const router = makeRouter("local", [localBackend(), vaultBackend()]);
    const context = createMockRpcContext({ user: mockUser });

    const dto = await call(router.getBackendConfig, undefined, { context });

    expect(dto.activeBackend).toBe("local");
    expect(dto.writable).toBe(true);
  });

  it("reports writable: false when a read-through (Vault) backend is active", async () => {
    const router = makeRouter("vault", [localBackend(), vaultBackend()]);
    const context = createMockRpcContext({ user: mockUser });

    const dto = await call(router.getBackendConfig, undefined, { context });

    expect(dto.activeBackend).toBe("vault");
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
    address: field.text({ label: "Address", format: "url" }),
    mount: field.text({ label: "Mount" }).default("secret"),
    credential: field.secret({ label: "Credential" }).optional(),
  }),
);

function externalWithConfig(stored?: Record<string, unknown>) {
  const configured: Array<{ values: Record<string, unknown>; clearSecrets: string[] }> = [];
  const backend: SecretBackend = {
    ...vaultBackend(),
    config: {
      form: externalForm,
      configure: async (input) => {
        configured.push(input);
      },
      load: async () =>
        stored ? { values: stored, storedSecretFields: ["credential"] } : undefined,
      testDraft: async ({ values }) => ({
        ok: values.address === "https://reachable.example",
        message: "checked",
      }),
    },
  };
  return { backend, configured };
}

const STORED = { address: "https://vault.internal.example:8200", mount: "kv-prod" };

const managerContext = () =>
  createMockRpcContext({
    pluginMetadata: { pluginId: "secrets" },
    user: {
      type: "user",
      id: "secrets-admin",
      accessRules: ["secrets.secret.read", "secrets.secret.manage"],
    },
  });

describe("getBackendConfig — backends and connection values", () => {
  it("lists every backend with its label, writability and config form", async () => {
    const router = makeRouter("local", [localBackend(), externalWithConfig(STORED).backend]);
    const dto = await call(router.getBackendConfig, undefined, { context: managerContext() });
    expect(
      dto.backends.map(({ id, label, writable, configured }) => ({ id, label, writable, configured })),
    ).toEqual([
      { id: "local", label: "Local", writable: true, configured: true },
      { id: "vault", label: "External store", writable: false, configured: true },
    ]);
    expect(dto.backends[0]?.configSchema).toBeUndefined();
    expect(dto.backends[1]?.configSchema).toHaveProperty("properties.credential.x-secret", true);
  });

  it("returns the stored connection values (never a secret) to a secrets manager", async () => {
    const router = makeRouter("vault", [externalWithConfig(STORED).backend]);
    const dto = await call(router.getBackendConfig, undefined, { context: managerContext() });
    expect(dto.configs?.vault).toEqual({ values: STORED, storedSecretFields: ["credential"] });
  });

  it("strips the connection values for a read-only caller but keeps the flags", async () => {
    const router = makeRouter("vault", [externalWithConfig(STORED).backend]);
    const context = createMockRpcContext({
      pluginMetadata: { pluginId: "secrets" },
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
    expect(dto.activeBackend).toBe("vault");
    expect(dto.writable).toBe(false);
    expect(JSON.stringify(dto)).not.toContain("vault.internal.example");
  });

  it("returns the connection values to wildcard admins", async () => {
    const router = makeRouter("vault", [externalWithConfig(STORED).backend]);
    const context = createMockRpcContext({ user: mockUser });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.configs?.vault?.values.mount).toBe("kv-prod");
  });
});

describe("setBackendConfig — validated against the backend's form", () => {
  it("stores a valid config: kept, replaced and cleared secrets", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const router = makeRouter("local", [localBackend(), backend]);
    const context = createMockRpcContext({ user: mockUser });
    await call(
      router.setBackendConfig,
      { activeBackend: "vault", config: { address: "https://v.example", credential: "" } },
      { context },
    );
    await call(
      router.setBackendConfig,
      { activeBackend: "vault", config: { address: "https://v.example", credential: "s.new" } },
      { context },
    );
    await call(
      router.setBackendConfig,
      {
        activeBackend: "vault",
        config: { address: "https://v.example", credential: SECRET_CLEAR_SENTINEL },
      },
      { context },
    );
    expect(configured).toEqual([
      { values: { address: "https://v.example", mount: "secret" }, clearSecrets: [] },
      { values: { address: "https://v.example", mount: "secret", credential: "s.new" }, clearSecrets: [] },
      { values: { address: "https://v.example", mount: "secret" }, clearSecrets: ["credential"] },
    ]);
  });

  it("rejects an invalid config with every issue mapped to its field", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const router = makeRouter("local", [localBackend(), backend]);
    const context = createMockRpcContext({ user: mockUser });
    const error = await call(
      router.setBackendConfig,
      { activeBackend: "vault", config: { address: "not a url", mount: 5 } },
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
    const router = makeRouter("local", [localBackend(), externalWithConfig().backend]);
    const context = createMockRpcContext({ user: mockUser });
    await expect(
      call(router.setBackendConfig, { activeBackend: "vault" }, { context }),
    ).rejects.toThrow(/not configured yet/);
  });

  it("refuses a config for a backend with nothing to configure", async () => {
    const router = makeRouter("local", [localBackend()]);
    const context = createMockRpcContext({ user: mockUser });
    await expect(
      call(router.setBackendConfig, { activeBackend: "local", config: { a: 1 } }, { context }),
    ).rejects.toThrow(/nothing to configure/);
  });
});

describe("testBackend — dry run of a draft config", () => {
  it("validates and tests the draft without saving or recording it", async () => {
    const { backend, configured } = externalWithConfig(STORED);
    const saved: unknown[] = [];
    const registry = createSecretBackendRegistry();
    registry.register(backend);
    const router = createSecretsRouter({
      backends: registry,
      getActiveBackendId: async () => "vault",
      setActiveBackendId: async () => {},
      emitChanged: async () => {},
      lastCheckStore: { load: async () => undefined, save: async (input) => void saved.push(input) },
    });
    const context = createMockRpcContext({ user: mockUser });
    const ok = await call(
      router.testBackend,
      { backend: "vault", config: { address: "https://reachable.example" } },
      { context },
    );
    expect(ok).toEqual({ ok: true, message: "checked" });
    const invalid = await call(
      router.testBackend,
      { backend: "vault", config: { address: "nope" } },
      { context },
    ).catch((caught: unknown) => caught);
    expect(invalid).toMatchObject({ data: { code: "CONFIG_VALIDATION" } });
    expect(configured).toEqual([]);
    expect(saved).toEqual([]);
  });
});
