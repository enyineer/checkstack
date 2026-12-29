import { describe, expect, it } from "bun:test";
import { internalSecretName } from "@checkstack/secrets-common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { createExistingSecretsLookup, findExistingSecretNames } from "./existing-secrets";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import { createFakeSecretBackend, TEST_PLUGIN_ID, testBackendId } from "./testing/fake-backend";

const local = createFakeSecretBackend({
  localId: "local",
  isDefault: true,
  seed: { OLD: "1", BOTH: "2", [internalSecretName("x")]: "3" },
});
const external = createFakeSecretBackend({
  localId: "external",
  write: false,
  seed: { NEW: "1", BOTH: "2" },
});
const down: SecretBackend = {
  ...external,
  list: async () => {
    throw new Error("unreachable");
  },
};

const find = (
  names: string[],
  options: {
    backends?: SecretBackend[];
    active?: string;
    missingBackendId?: string;
  } = {},
) =>
  findExistingSecretNames({
    names,
    backends: options.backends ?? [local, external],
    activeBackendId: testBackendId(options.active ?? "external"),
    missingBackendId: options.missingBackendId,
  }).then((known) => [...known].toSorted());

describe("findExistingSecretNames", () => {
  it("still knows the secrets of the store that is not active", async () => {
    expect(await find(["OLD", "NEW", "BOTH", "GONE"])).toEqual(["BOTH", "NEW", "OLD"]);
    expect(await find(["OLD", "NEW"], { active: "local" })).toEqual(["NEW", "OLD"]);
  });

  it("does not ask an inactive store about names the active one holds", async () => {
    expect(await find(["OLD"], { backends: [down, local], active: "local" })).toEqual(["OLD"]);
  });

  it("throws instead of reporting a secret missing when a store cannot answer", async () => {
    await expect(
      find(["GONE"], { backends: [local, down], active: "local" }),
    ).rejects.toThrow("unreachable");
  });

  it("throws when the chosen store is not installed", async () => {
    const options = { backends: [local], active: "local", missingBackendId: "x.vault" };
    await expect(find(["NEW"], options)).rejects.toThrow("not installed");
    expect(await find(["OLD"], options)).toEqual(["OLD"]);
  });

  it("never reports an internal secret", async () => {
    expect(await find([internalSecretName("x")])).toEqual([]);
  });
});

describe("createExistingSecretsLookup", () => {
  const lookup = (chosen: string | undefined, active: string) => {
    const backends = createSecretBackendRegistry();
    for (const backend of [local, external]) {
      backends.register({ backend, owner: { pluginId: TEST_PLUGIN_ID } });
    }
    return createExistingSecretsLookup({
      backends,
      getActiveBackendId: async () => testBackendId(active),
      loadChosenBackendId: async () => chosen,
    });
  };

  it("asks every registered store, not only the active one", async () => {
    const find = lookup(testBackendId("local"), "local");
    expect([...(await find(["OLD", "NEW", "GONE"]))].toSorted()).toEqual(["NEW", "OLD"]);
  });

  it("notices that the chosen store is gone and the default stands in for it", async () => {
    await expect(lookup("vault.vault", "local")(["GONE"])).rejects.toThrow("not installed");
  });
});
