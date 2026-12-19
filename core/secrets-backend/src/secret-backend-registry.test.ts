import { describe, it, expect } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import { createSecretReferenceRegistry } from "./secret-reference";
import { createFakeSecretBackend, testBackendId } from "./testing/fake-backend";

/** A backend whose id is qualified with `pluginId`, as a real backend plugin declares it. */
const backendOf = ({
  pluginId,
  localId,
  ...options
}: {
  pluginId: string;
  localId: string;
  write?: boolean;
  isDefault?: boolean;
}) => {
  const backend = createFakeSecretBackend({ localId, ...options });
  return { ...backend, id: `${pluginId}.${localId}` };
};

describe("createSecretBackendRegistry", () => {
  it("throws on a duplicate id, naming both plugins", () => {
    const registry = createSecretBackendRegistry();
    registry.register({
      backend: backendOf({
        pluginId: "shared",
        localId: "vault",
        write: false,
      }),
      owner: { pluginId: "shared" },
    });
    expect(() =>
      registry.register({
        backend: backendOf({
          pluginId: "shared",
          localId: "vault",
          write: false,
        }),
        owner: { pluginId: "shared" },
      }),
    ).toThrow(/registered it twice/);
  });

  it("rejects an id in another plugin's namespace (no spoofing)", () => {
    const registry = createSecretBackendRegistry();
    expect(() =>
      registry.register({
        backend: backendOf({
          pluginId: "secrets-backend-vault",
          localId: "vault",
          write: false,
        }),
        owner: { pluginId: "evil-plugin" },
      }),
    ).toThrow(/evil-plugin.*secrets-backend-vault/s);
  });

  it("rejects an id that is not qualified at all", () => {
    const registry = createSecretBackendRegistry();
    expect(() =>
      registry.register({
        backend: {
          ...createFakeSecretBackend({ localId: "x", write: false }),
          id: "x",
        },
        owner: { pluginId: "p" },
      }),
    ).toThrow(/must be qualified/);
  });

  it("removes only the uninstalled plugin's backend and disposes it", async () => {
    const registry = createSecretBackendRegistry();
    let disposed = 0;
    registry.register({
      backend: backendOf({
        pluginId: "secrets-backend-local",
        localId: "local",
        isDefault: true,
      }),
      owner: { pluginId: "secrets-backend-local" },
    });
    registry.register({
      backend: {
        ...backendOf({
          pluginId: "secrets-backend-vault",
          localId: "vault",
          write: false,
        }),
        dispose: () => {
          disposed++;
        },
      },
      owner: { pluginId: "secrets-backend-vault" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "secrets-backend-vault" });
    await Promise.resolve();
    expect(registry.has("secrets-backend-vault.vault")).toBe(false);
    expect(registry.ids()).toEqual(["secrets-backend-local.local"]);
    expect(() => registry.get("secrets-backend-vault.vault")).toThrow(
      "not registered",
    );
    expect(disposed).toBe(1);
  });

  describe("default backend", () => {
    it("is the backend that declares capabilities.default, never chosen by id", () => {
      const registry = createSecretBackendRegistry();
      registry.register({
        backend: backendOf({
          pluginId: "acme-vault",
          localId: "vault",
          write: false,
        }),
        owner: { pluginId: "acme-vault" },
      });
      registry.register({
        backend: backendOf({
          pluginId: "acme-store",
          localId: "store",
          isDefault: true,
        }),
        owner: { pluginId: "acme-store" },
      });
      expect(registry.defaultId()).toBe("acme-store.store");
      expect(registry.getDefault().id).toBe("acme-store.store");
    });

    it("throws a clear error when no backend declares it", () => {
      const registry = createSecretBackendRegistry();
      registry.register({
        backend: backendOf({
          pluginId: "acme-vault",
          localId: "vault",
          write: false,
        }),
        owner: { pluginId: "acme-vault" },
      });
      expect(registry.defaultId()).toBeUndefined();
      expect(() => registry.getDefault()).toThrow(/No default secret backend/);
    });

    it("rejects a second default naming both plugins", () => {
      const registry = createSecretBackendRegistry();
      registry.register({
        backend: backendOf({
          pluginId: "first",
          localId: "a",
          isDefault: true,
        }),
        owner: { pluginId: "first" },
      });
      expect(() =>
        registry.register({
          backend: backendOf({
            pluginId: "second",
            localId: "b",
            isDefault: true,
          }),
          owner: { pluginId: "second" },
        }),
      ).toThrow(/first.*second|second.*first/s);
    });

    it("rejects a read-only default", () => {
      const registry = createSecretBackendRegistry();
      expect(() =>
        registry.register({
          backend: backendOf({
            pluginId: "ro",
            localId: "a",
            write: false,
            isDefault: true,
          }),
          owner: { pluginId: "ro" },
        }),
      ).toThrow(/read-only/);
    });
  });

  describe("declared writability", () => {
    it("rejects write: true without set and delete", () => {
      const registry = createSecretBackendRegistry();
      const backend = backendOf({ pluginId: "p", localId: "a" });
      expect(() =>
        registry.register({
          backend: { ...backend, set: undefined },
          owner: { pluginId: "p" },
        }),
      ).toThrow(/does not implement both set and delete/);
    });

    it("rejects set/delete without write: true (no duck typing)", () => {
      const registry = createSecretBackendRegistry();
      const backend = backendOf({ pluginId: "p", localId: "a" });
      expect(() =>
        registry.register({
          backend: {
            ...backend,
            capabilities: {
              ...backend.capabilities,
              write: false,
              default: false,
            },
          },
          owner: { pluginId: "p" },
        }),
      ).toThrow(/does not declare capabilities.write/);
    });
  });

  it("keeps test ids qualified with the test plugin", () => {
    expect(testBackendId("local")).toBe("test.local");
  });
});

describe("createSecretReferenceRegistry", () => {
  const contributor = (sourceId: string) => ({
    sourceId,
    kindLabel: sourceId,
    access: {
      pluginMetadata: { pluginId: sourceId },
      rule: {
        qualifiedId: `${sourceId}.read`,
        resource: sourceId,
        level: "read" as const,
      },
    },
    listReferences: async () => [],
  });

  it("throws on a duplicate source id, naming the plugin", () => {
    const registry = createSecretReferenceRegistry();
    registry.register({
      contributor: contributor("healthcheck"),
      owner: { pluginId: "healthcheck" },
    });
    expect(() =>
      registry.register({
        contributor: contributor("healthcheck"),
        owner: { pluginId: "healthcheck" },
      }),
    ).toThrow(/healthcheck/);
  });

  it("rejects a source id that is another plugin's (a plugin cannot report as another)", () => {
    const registry = createSecretReferenceRegistry();
    expect(() =>
      registry.register({
        contributor: contributor("healthcheck"),
        owner: { pluginId: "evil" },
      }),
    ).toThrow(/evil.*healthcheck/s);
  });

  it("accepts the plugin's id and a <pluginId>.<name> id", () => {
    const registry = createSecretReferenceRegistry();
    registry.register({
      contributor: contributor("alpha"),
      owner: { pluginId: "alpha" },
    });
    registry.register({
      contributor: contributor("alpha.runs"),
      owner: { pluginId: "alpha" },
    });
    expect(registry.list().map((c) => c.sourceId)).toEqual([
      "alpha",
      "alpha.runs",
    ]);
  });

  it("drops an uninstalled plugin's source and keeps the others", () => {
    const registry = createSecretReferenceRegistry();
    registry.register({
      contributor: contributor("alpha"),
      owner: { pluginId: "alpha" },
    });
    registry.register({
      contributor: contributor("beta"),
      owner: { pluginId: "beta" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "alpha" });
    expect(registry.list().map((c) => c.sourceId)).toEqual(["beta"]);
  });
});
