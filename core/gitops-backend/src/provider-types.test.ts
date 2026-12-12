import { describe, expect, it } from "bun:test";
import { gitopsProviderTypeRegistry } from "@checkstack/gitops-common";
import {
  BUILTIN_PROVIDER_TYPES,
  createDefaultProviderTypeRegistry,
  createProviderConfigValidator,
  describeProviderTypes,
} from "./provider-types";

describe("provider type registry", () => {
  it("has GitHub and GitLab built in, each with its own scraper", () => {
    const registry = createDefaultProviderTypeRegistry();
    expect(registry.list().map((type) => type.id)).toEqual(["github", "gitlab"]);
    expect(registry.get("github")?.scraper).not.toBe(registry.get("gitlab")?.scraper);
  });

  it("refuses a second type with the same id", () => {
    const registry = createDefaultProviderTypeRegistry();
    const github = BUILTIN_PROVIDER_TYPES[0];
    if (!github) throw new Error("no built-in types");
    expect(() => registry.register(github)).toThrow(/already registered/);
  });

  it("serves every type's form as JSON Schema, sorted by label", () => {
    const described = describeProviderTypes(createDefaultProviderTypeRegistry());
    expect(described.map((type) => type.label)).toEqual(["GitHub", "GitLab"]);
    for (const type of described) {
      expect(type.configSchema).toHaveProperty("properties.target");
      expect(type.configSchema).toHaveProperty("properties.syncInterval.x-duration");
    }
  });

  it("links a synced file to the host's web UI", () => {
    const registry = createDefaultProviderTypeRegistry();
    const link = (id: string) =>
      registry
        .get(id)
        ?.sourceUrl?.({
          baseUrl: null,
          target: "acme/infra",
          config: {},
          repository: "acme/infra",
          filePath: "a.yaml",
        });
    expect(link("github")).toBe("https://github.com/acme/infra/blob/HEAD/a.yaml");
    expect(link("gitlab")).toBe("https://gitlab.com/acme/infra/-/blob/HEAD/a.yaml");
  });
});

describe("provider config validator (AI dry run)", () => {
  const validator = createProviderConfigValidator({
    registry: createDefaultProviderTypeRegistry(),
    providerTypeOf: async (providerId) => (providerId === "p-1" ? "gitlab" : undefined),
  });

  it("covers the provider type registry", () => {
    expect(validator.registry).toBe(gitopsProviderTypeRegistry);
    expect(validator.typeIds()).toEqual(["github", "gitlab"]);
  });

  it("validates a config against its type's form", () => {
    const schema = validator.schemaOf({ typeId: "github" });
    expect(schema?.safeParse({ target: "acme" }).success).toBe(true);
    expect(schema?.safeParse({ target: "acme", syncInterval: 10 }).success).toBe(false);
    expect(validator.schemaOf({ typeId: "bitbucket" })).toBeUndefined();
  });

  it("looks up the type of an existing provider for an update", async () => {
    expect(await validator.typeOfObject?.({ objectId: "p-1" })).toBe("gitlab");
    expect(await validator.typeOfObject?.({ objectId: "gone" })).toBeUndefined();
  });
});
