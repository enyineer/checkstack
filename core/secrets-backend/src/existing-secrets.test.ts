import { describe, expect, it } from "bun:test";
import { internalSecretName } from "@checkstack/secrets-common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { findExistingSecretNames } from "./existing-secrets";
import { createFakeSecretBackend, testBackendId } from "./testing/fake-backend";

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
