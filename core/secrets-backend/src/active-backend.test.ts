import { describe, it, expect } from "bun:test";
import { internalSecretName } from "@checkstack/secrets-common";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import { createActiveBackendStore } from "./active-backend";
import {
  createFakeSecretBackend,
  TEST_PLUGIN_ID,
  testBackendId,
} from "./testing/fake-backend";

function fakeBackend(localId: string, values: Record<string, string>) {
  return createFakeSecretBackend({ localId, seed: values, write: localId === "local", isDefault: localId === "local" });
}

describe("createActiveBackendStore", () => {
  it("resolves through whichever backend is active, and re-routes on switch", async () => {
    const registry = createSecretBackendRegistry();
    registry.register({ backend: fakeBackend("local", { db_pass: "local-value" }), owner: { pluginId: TEST_PLUGIN_ID } });
    registry.register({ backend: fakeBackend("vault", { db_pass: "vault-value" }), owner: { pluginId: TEST_PLUGIN_ID } });

    let active = testBackendId("local");
    const store = createActiveBackendStore({
      backends: registry,
      getActiveBackendId: async () => active,
    });

    expect(await store.resolve("db_pass")).toBe("local-value");

    // Switch the active backend to vault — resolution re-routes with no
    // other change (the Phase-4 acceptance: active_backend=vault routes
    // resolution through Vault).
    active = testBackendId("vault");
    expect(await store.resolve("db_pass")).toBe("vault-value");
  });

  it("throws a clear error when the active backend lacks the secret", async () => {
    const registry = createSecretBackendRegistry();
    registry.register({ backend: fakeBackend("vault", {}), owner: { pluginId: TEST_PLUGIN_ID } });
    const store = createActiveBackendStore({
      backends: registry,
      getActiveBackendId: async () => testBackendId("vault"),
    });
    await expect(store.resolve("absent")).rejects.toThrow(
      "Secret not found: absent",
    );
  });

  it("treats a reserved platform name as missing, alone and in a batch", async () => {
    const name = internalSecretName("some-plugin", "config-key");
    const registry = createSecretBackendRegistry();
    registry.register({ backend: fakeBackend("local", { [name]: "hidden", A: "a" }), owner: { pluginId: TEST_PLUGIN_ID } });
    const store = createActiveBackendStore({
      backends: registry,
      getActiveBackendId: async () => testBackendId("local"),
    });
    await expect(store.resolve(name)).rejects.toThrow(`Secret not found: ${name}`);
    await expect(store.resolveMany!(["A", name])).rejects.toThrow(`Secret not found: ${name}`);
  });

  describe("resolveMany", () => {
    it("resolves the active backend id exactly once for the whole batch", async () => {
      const registry = createSecretBackendRegistry();
      registry.register({
        backend: fakeBackend("local", { A: "a-val", B: "b-val", C: "c-val" }),
        owner: { pluginId: TEST_PLUGIN_ID },
      });

      let idReads = 0;
      const store = createActiveBackendStore({
        backends: registry,
        getActiveBackendId: async () => {
          idReads++;
          return testBackendId("local");
        },
      });

      const resolved = await store.resolveMany!(["A", "B", "C"]);
      expect(idReads).toBe(1);
      expect(resolved).toEqual(
        new Map([
          ["A", "a-val"],
          ["B", "b-val"],
          ["C", "c-val"],
        ]),
      );
    });

    it("de-dupes names and reads the active backend id once", async () => {
      const registry = createSecretBackendRegistry();
      let gets = 0;
      const counting = fakeBackend("local", {});
      counting.get = async ({ name }) => {
        gets++;
        return { value: `val-${name}` };
      };
      registry.register({ backend: counting, owner: { pluginId: TEST_PLUGIN_ID } });

      let idReads = 0;
      const store = createActiveBackendStore({
        backends: registry,
        getActiveBackendId: async () => {
          idReads++;
          return testBackendId("local");
        },
      });

      const resolved = await store.resolveMany!(["dup", "dup", "other"]);
      expect(idReads).toBe(1);
      expect(gets).toBe(2); // distinct names only
      expect(resolved).toEqual(
        new Map([
          ["dup", "val-dup"],
          ["other", "val-other"],
        ]),
      );
    });

    it("returns an empty map (and reads no backend id) for empty input", async () => {
      const registry = createSecretBackendRegistry();
      registry.register({ backend: fakeBackend("local", {}), owner: { pluginId: TEST_PLUGIN_ID } });

      let idReads = 0;
      const store = createActiveBackendStore({
        backends: registry,
        getActiveBackendId: async () => {
          idReads++;
          return testBackendId("local");
        },
      });

      const resolved = await store.resolveMany!([]);
      expect(resolved.size).toBe(0);
      expect(idReads).toBe(0);
    });

    it("throws Secret not found on any absent name", async () => {
      const registry = createSecretBackendRegistry();
      registry.register({ backend: fakeBackend("local", { A: "a-val" }), owner: { pluginId: TEST_PLUGIN_ID } });
      const store = createActiveBackendStore({
        backends: registry,
        getActiveBackendId: async () => testBackendId("local"),
      });
      await expect(store.resolveMany!(["A", "missing"])).rejects.toThrow(
        "Secret not found: missing",
      );
    });
  });
});
