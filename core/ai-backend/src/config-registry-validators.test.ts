import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { ConfigRegistryValidator } from "@checkstack/backend-api";
import { createConfigRegistryValidators } from "./config-registry-validators";

const validator = ({ id }: { id: string }): ConfigRegistryValidator =>
  ({
    registry: { id },
    schemaOf: () => undefined,
    typeIds: () => [],
  }) as unknown as ConfigRegistryValidator;

describe("config registry validators", () => {
  it("accepts a validator for a registry in the plugin's own namespace and refuses a foreign one", () => {
    const validators = createConfigRegistryValidators();
    const handle = validators.forOwner({ pluginId: "storage" });
    handle.register(validator({ id: "storage.adapters" }));
    expect(() => handle.register(validator({ id: "other.adapters" }))).toThrow();
  });

  it("throws on a duplicate registry id, naming both plugins", () => {
    const validators = createConfigRegistryValidators();
    validators.forOwner({ pluginId: "a" }).register(validator({ id: "a.things" }));
    expect(() =>
      validators.forOwner({ pluginId: "b" }).register(validator({ id: "a.things" })),
    ).toThrow(/a.*b|b.*a/s);
  });

  it("forgets a plugin's validators when it is uninstalled", () => {
    const validators = createConfigRegistryValidators();
    validators.forOwner({ pluginId: "uninstalled-plugin" }).register(
      validator({ id: "uninstalled-plugin.things" }),
    );
    expect(validators.list().length).toBe(1);
    const removed = unregisterAllRegistriesByOwner({ pluginId: "uninstalled-plugin" });
    expect(removed.some((entry) => entry.registry === "ai.configRegistryValidator")).toBe(true);
    expect(validators.list().length).toBe(0);
  });
});
