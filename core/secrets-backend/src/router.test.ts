import { describe, it, expect } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createSecretsRouter } from "./router";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import type { SecretBackend } from "./secret-backend";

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

/** Vault-like backend exposing connection metadata. */
function vaultWithMeta(): SecretBackend {
  return {
    ...vaultBackend(),
    getConfigMeta: async () => ({
      address: "https://vault.internal.example:8200",
      mount: "kv-prod",
      authMethod: "approle" as const,
      role: "checkstack-role-id",
      authMount: "approle",
      namespace: "ops",
      hasCredential: true,
    }),
  };
}

describe("getBackendConfig — connection metadata is manage-only", () => {
  it("returns the Vault metadata to a secrets manager", async () => {
    const router = makeRouter("vault", [vaultWithMeta()]);
    const context = createMockRpcContext({
      pluginMetadata: { pluginId: "secrets" },
      user: {
        type: "user",
        id: "secrets-admin",
        accessRules: ["secrets.secret.read", "secrets.secret.manage"],
      },
    });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.vault?.address).toBe("https://vault.internal.example:8200");
  });

  it("strips the Vault metadata for a read-only caller but keeps the flags", async () => {
    const router = makeRouter("vault", [vaultWithMeta()]);
    const context = createMockRpcContext({
      pluginMetadata: { pluginId: "secrets" },
      user: {
        type: "user",
        id: "reader",
        accessRules: ["secrets.secret.read"],
      },
    });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.vault).toBeUndefined();
    expect(dto.activeBackend).toBe("vault");
    expect(dto.writable).toBe(false);
    expect(JSON.stringify(dto)).not.toContain("vault.internal.example");
  });

  it("returns the Vault metadata to wildcard admins", async () => {
    const router = makeRouter("vault", [vaultWithMeta()]);
    const context = createMockRpcContext({ user: mockUser });
    const dto = await call(router.getBackendConfig, undefined, { context });
    expect(dto.vault?.mount).toBe("kv-prod");
  });
});
