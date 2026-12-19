import { describe, expect, it } from "bun:test";

import {
  backstageImportExtrasSchema,
  backstageImportProviderForm,
  backstageSystemDisplayName,
  buildBackstageSystemManifest,
  catalogEntitySourceRef,
  foldBackstageEntityName,
  isEntityImported,
  planBackstageImport,
  type BackstageCatalogEntity,
} from "./import-provider";

const ENTITY_NAME_REGEX = /^[a-z0-9][a-z0-9-]*$/;

function entity(overrides: Partial<BackstageCatalogEntity> = {}): BackstageCatalogEntity {
  return {
    apiVersion: "backstage.io/v1alpha1",
    kind: "Component",
    metadata: {
      name: "payments-api",
      namespace: "default",
      title: "Payments API",
      annotations: { "checkstack.dev/import": "true" },
    },
    ...overrides,
  };
}

describe("isEntityImported", () => {
  it("requires the import annotation and the allow-list", () => {
    const namespaces = ["default"];
    const kinds = ["component"];
    expect(isEntityImported({ entity: entity(), namespaces, kinds })).toBe(true);
    expect(
      isEntityImported({
        entity: entity({ metadata: { name: "x", namespace: "default" } }),
        namespaces,
        kinds,
      }),
    ).toBe(false);
    expect(
      isEntityImported({
        entity: entity({
          metadata: {
            name: "x",
            namespace: "other",
            annotations: { "checkstack.dev/import": "true" },
          },
        }),
        namespaces,
        kinds,
      }),
    ).toBe(false);
    expect(
      isEntityImported({
        entity: entity({ kind: "API" }),
        namespaces,
        kinds,
      }),
    ).toBe(false);
  });
});

describe("foldBackstageEntityName", () => {
  it("folds a source ref into a regex-valid, prefixed, bounded name", () => {
    const name = foldBackstageEntityName({
      sourceRef: "backstage:default/component/payments-api",
    });
    expect(name.startsWith("backstage-")).toBe(true);
    expect(name).toMatch(ENTITY_NAME_REGEX);
    expect(name.length).toBeLessThanOrEqual(63);
  });

  it("keeps two refs with the same slug distinct", () => {
    const a = foldBackstageEntityName({ sourceRef: "backstage:default/component/a/b" });
    const b = foldBackstageEntityName({ sourceRef: "backstage:default/component/a-b" });
    expect(a).not.toBe(b);
  });

  it("never exceeds the 63-character bound for a very long ref", () => {
    const name = foldBackstageEntityName({
      sourceRef: `backstage:default/component/${"very-long-name-".repeat(10)}`,
    });
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name).toMatch(ENTITY_NAME_REGEX);
  });
});

describe("buildBackstageSystemManifest", () => {
  it("synthesizes a System manifest from the entity", () => {
    const manifest = JSON.parse(buildBackstageSystemManifest({ entity: entity() })) as {
      kind: string;
      metadata: { name: string; title: string };
    };
    expect(manifest.kind).toBe("System");
    expect(manifest.metadata.title).toBe("Payments API");
    expect(manifest.metadata.name).toBe(
      foldBackstageEntityName({
        sourceRef: catalogEntitySourceRef({ entity: entity() }),
      }),
    );
  });

  it("names the system from the entity title, else its name", () => {
    expect(backstageSystemDisplayName({ entity: entity() })).toBe("Payments API");
    expect(
      backstageSystemDisplayName({
        entity: entity({ metadata: { name: "payments-api", namespace: "default" } }),
      }),
    ).toBe("payments-api");
  });
});

describe("planBackstageImport (dry run)", () => {
  const namespaces = ["default"];
  const kinds = ["component"];

  it("plans a create, an update and an orphan with readable lines", () => {
    const plan = planBackstageImport({
      entities: [
        entity({ metadata: { name: "payments-api", namespace: "default", annotations: { "checkstack.dev/import": "true" } } }),
        entity({ metadata: { name: "search", namespace: "default", annotations: { "checkstack.dev/import": "true" } } }),
      ],
      namespaces,
      kinds,
      managedEntityNames: [
        foldBackstageEntityName({
          sourceRef: catalogEntitySourceRef({
            entity: entity({ metadata: { name: "payments-api", namespace: "default" } }),
          }),
        }),
        "backstage-default-component-gone-000000",
      ],
    });
    expect(plan.create.map((entry) => entry.entityRef)).toEqual(["component:default/search"]);
    expect(plan.update.map((entry) => entry.entityRef)).toEqual([
      "component:default/payments-api",
    ]);
    expect(plan.orphan).toEqual(["backstage-default-component-gone-000000"]);
    expect(plan.create[0]?.summary).toContain("Create system");
    // The display name comes from the entity, the stable key stays the folded id.
    expect(plan.update[0]?.systemName).toBe("payments-api");
    expect(plan.update[0]?.systemKey).toBe(
      foldBackstageEntityName({
        sourceRef: catalogEntitySourceRef({
          entity: entity({ metadata: { name: "payments-api", namespace: "default" } }),
        }),
      }),
    );
    expect(plan.update[0]?.summary).toContain("payments-api");
  });

  it("ignores an entity outside the allow-list", () => {
    const plan = planBackstageImport({
      entities: [entity({ kind: "API" })],
      namespaces,
      kinds,
      managedEntityNames: [],
    });
    expect(plan.create).toEqual([]);
  });
});

describe("backstage import provider form", () => {
  it("serves the shared fields plus the allow-list extras as JSON Schema", () => {
    const json = backstageImportProviderForm.toJsonSchema() as {
      properties: Record<string, unknown>;
    };
    for (const key of ["target", "authToken", "syncInterval", "deletionPolicy", "namespaces", "kinds", "groupTeamMap"]) {
      expect(json.properties).toHaveProperty(key);
    }
  });

  it("keeps the frozen extras schema in step with the form", () => {
    const parsed = backstageImportExtrasSchema.safeParse({
      namespaces: ["default"],
      kinds: ["component"],
    });
    expect(parsed.success).toBe(true);
    // catalogUrl belongs to the shared target column, not the extras.
    const withExtra = backstageImportExtrasSchema.parse({
      catalogUrl: "x",
      namespaces: ["default"],
      kinds: ["component"],
    });
    expect(withExtra).not.toHaveProperty("catalogUrl");
  });

  it("carries the admin group-to-team map in the extras", () => {
    const parsed = backstageImportExtrasSchema.parse({
      namespaces: ["default"],
      kinds: ["component"],
      groupTeamMap: { "group:default/payments": "team-1" },
    });
    expect(parsed.groupTeamMap).toEqual({ "group:default/payments": "team-1" });
  });
});
