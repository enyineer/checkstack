import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { gitProviderConfigForm, gitopsProviderTypeRegistry } from "@checkstack/gitops-common";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import {
  createProviderConfigValidator,
  createProviderTypeRegistry,
  describeProviderTypes,
} from "./provider-types";

const form = gitProviderConfigForm({
  targetPlaceholder: "my-org",
  targetDescription: "An organization.",
  baseUrlPlaceholder: "https://git.example.com/api",
  baseUrlDescription: "self-hosted",
  tokenPlaceholder: "tok",
  tokenDescription: "A token.",
});

const typeOf = (id: string, label = id): GitOpsProviderType => ({
  id,
  label,
  icon: "GitBranch",
  configForm: form,
  scraper: { discoverFiles: async () => ({ files: [], unread: [] }) },
});

const seeded = () => {
  const registry = createProviderTypeRegistry();
  registry.register({ type: typeOf("alpha", "Alpha"), owner: { pluginId: "host-a" } });
  registry.register({ type: typeOf("beta", "Beta"), owner: { pluginId: "host-b" } });
  return registry;
};

describe("provider type registry", () => {
  it("ships no built-in type: every id is qualified by its contributing plugin", () => {
    expect(createProviderTypeRegistry().list()).toEqual([]);
    expect(
      seeded()
        .list()
        .map((type) => type.id),
    ).toEqual(["host-a.alpha", "host-b.beta"]);
    expect(seeded().get("host-a.alpha")?.ownerPluginId).toBe("host-a");
    expect(seeded().get("alpha")).toBeUndefined();
  });

  it("lets two plugins use the same local id", () => {
    const registry = createProviderTypeRegistry();
    registry.register({ type: typeOf("git"), owner: { pluginId: "one" } });
    registry.register({ type: typeOf("git"), owner: { pluginId: "two" } });
    expect(registry.list().map((type) => type.id)).toEqual(["one.git", "two.git"]);
  });

  it("refuses a plugin registering the same local id twice, naming it", () => {
    const registry = seeded();
    expect(() =>
      registry.register({ type: typeOf("alpha"), owner: { pluginId: "host-a" } }),
    ).toThrow(/Duplicate gitops.providerType "host-a.alpha".*'host-a'/);
  });

  it("drops an uninstalled plugin's provider types", () => {
    const registry = createProviderTypeRegistry();
    registry.register({ type: typeOf("extra"), owner: { pluginId: "gone-plugin" } });
    unregisterAllRegistriesByOwner({ pluginId: "gone-plugin" });
    expect(registry.get("gone-plugin.extra")).toBeUndefined();
  });

  it("serves every type with its icon and form as JSON Schema, sorted by label", () => {
    const described = describeProviderTypes(seeded());
    expect(described.map((type) => type.label)).toEqual(["Alpha", "Beta"]);
    for (const type of described) {
      expect(type.icon).toBe("GitBranch");
      expect(type.configSchema).toHaveProperty("properties.target");
      expect(type.configSchema).toHaveProperty("properties.syncInterval.x-duration");
    }
  });

  it("lists a type with an `order` before the others", () => {
    const registry = seeded();
    registry.register({
      type: { ...typeOf("zeta", "Zeta"), order: 1 },
      owner: { pluginId: "host-z" },
    });
    expect(describeProviderTypes(registry).map((type) => type.label)).toEqual([
      "Zeta",
      "Alpha",
      "Beta",
    ]);
  });
});

describe("provider config validator (AI dry run)", () => {
  const validator = createProviderConfigValidator({
    registry: seeded(),
    providerTypeOf: async (providerId) => (providerId === "p-1" ? "host-b.beta" : undefined),
  });

  it("covers the provider type registry", () => {
    expect(validator.registry).toBe(gitopsProviderTypeRegistry);
    expect(validator.typeIds()).toEqual(["host-a.alpha", "host-b.beta"]);
  });

  it("validates a config against its type's form", () => {
    const schema = validator.schemaOf({ typeId: "host-a.alpha" });
    expect(schema?.safeParse({ target: "acme" }).success).toBe(true);
    expect(schema?.safeParse({ target: "acme", syncInterval: 10 }).success).toBe(false);
    expect(validator.schemaOf({ typeId: "bitbucket" })).toBeUndefined();
  });

  it("looks up the type of an existing provider for an update", async () => {
    expect(await validator.typeOfObject?.({ objectId: "p-1" })).toBe("host-b.beta");
    expect(await validator.typeOfObject?.({ objectId: "gone" })).toBeUndefined();
  });
});
