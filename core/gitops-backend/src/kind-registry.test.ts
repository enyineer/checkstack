import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { defineMessages, type PluginMetadata, testPluginMetadata } from "@checkstack/common";
import {
  createEntityKindRegistry,
  eraseKindDefinition,
  eraseKindExtension,
} from "./kind-registry";
import type { ReconcileContext } from "@checkstack/gitops-backend-api";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";

describe("EntityKindRegistry", () => {
  it("registers a kind and retrieves it", () => {
    const registry = createEntityKindRegistry();
    const specSchema = z.object({ description: z.string().optional() });

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema,
      reconcile: async () => ({ entityId: "test-id" }),
    });

    const kind = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });
    expect(kind).toBeDefined();
    expect(kind?.kind).toBe("System");
  });

  it("answers a lookup with the v1alpha1 alias exactly like v1", () => {
    const registry = createEntityKindRegistry();
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({ description: z.string().optional() }),
      reconcile: async () => ({ entityId: "test-id" }),
    });
    registry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthcheck",
      specSchema: z.array(z.object({ ref: z.string() })).optional(),
      reconcile: async () => {},
    });

    // The same registry entry, extensions and merged schema answer to either
    // spelling, so a sync treats the two manifests identically.
    expect(
      registry.getKind({ apiVersion: "checkstack.io/v1alpha1", kind: "System" }),
    ).toBe(registry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" }));
    expect(
      registry.getExtensions({
        apiVersion: "checkstack.io/v1alpha1",
        kind: "System",
      }),
    ).toEqual(registry.getExtensions({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" }));
    expect(
      registry.describeKind({ kind: "System", apiVersion: "checkstack.io/v1alpha1" }),
    ).toEqual(
      registry.describeKind({ kind: "System", apiVersion: CHECKSTACK_API_VERSION }),
    );
  });

  it("throws on duplicate kind registration", () => {
    const registry = createEntityKindRegistry();
    const def = {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      label: "System",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
    };

    registry.register(def);
    expect(() => registry.register(def)).toThrow(/Duplicate gitops.entityKind/);
  });

  it("registers a kind extension", () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({ description: z.string().optional() }),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    registry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthcheck",
      specSchema: z.array(z.object({ ref: z.string() })).optional(),
      reconcile: async () => {},
    });

    const extensions = registry.getExtensions({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });
    expect(extensions).toHaveLength(1);
    expect(extensions[0].namespace).toBe("healthcheck");
  });

  it("throws on duplicate extension namespace", () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    const extDef = {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthcheck",
      specSchema: z.object({}).optional(),
      reconcile: async () => {},
    };

    registry.registerKindExtension(extDef);
    expect(() => registry.registerKindExtension(extDef)).toThrow(
      /Duplicate gitops.entityKindExtension/,
    );
  });

  it("allows registering extensions before the kind itself", () => {
    const registry = createEntityKindRegistry();

    // Extension first
    registry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthcheck",
      specSchema: z.array(z.object({ ref: z.string() })).optional(),
      reconcile: async () => {},
    });

    // Kind after
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({ description: z.string().optional() }),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    const kind = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });
    expect(kind).toBeDefined();

    const extensions = registry.getExtensions({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });
    expect(extensions).toHaveLength(1);
  });

  it("builds a merged spec schema with extensions", () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({ description: z.string().optional() }),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    registry.registerKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthcheck",
      specSchema: z.array(z.object({ ref: z.string() })).optional(),
      reconcile: async () => {},
    });

    const merged = registry.getMergedSpecSchema({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });

    // Should validate base spec fields
    const result1 = merged.safeParse({ description: "test" });
    expect(result1.success).toBe(true);

    // Should validate extension namespace fields
    const result2 = merged.safeParse({
      description: "test",
      healthcheck: [{ ref: "my-check" }],
    });
    expect(result2.success).toBe(true);

    // Extension namespace should be optional
    const result3 = merged.safeParse({});
    expect(result3.success).toBe(true);
  });

  it("lists all registered kinds", () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Healthcheck", label: "Healthcheck",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
    });

    expect(registry.getKinds()).toHaveLength(2);
  });

  it("returns empty array for extensions of unregistered kind", () => {
    const registry = createEntityKindRegistry();
    const extensions = registry.getExtensions({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Unknown",
    });
    expect(extensions).toHaveLength(0);
  });

  describe("describeKinds", () => {
    it("returns JSON Schema representations of registered kinds", () => {
      const registry = createEntityKindRegistry();

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System", label: "System",
        specSchema: z.object({
          description: z.string().optional(),
          tier: z.enum(["critical", "standard"]),
        }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      const described = registry.describeKinds();
      expect(described).toHaveLength(1);

      const sys = described[0];
      expect(sys.apiVersion).toBe(CHECKSTACK_API_VERSION);
      expect(sys.kind).toBe("System");
      expect(sys.metadataSchema).toBeDefined();
      expect(sys.specSchema).toBeDefined();
      expect(sys.extensions).toHaveLength(0);

      // Verify JSON Schema structure
      const schema = sys.specSchema as Record<string, unknown>;
      expect(schema.type).toBe("object");
      const props = schema.properties as Record<string, Record<string, unknown>>;
      expect(props.description).toBeDefined();
      expect(props.tier).toBeDefined();
    });

    it("includes extensions in the description", () => {
      const registry = createEntityKindRegistry();

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System", label: "System",
        specSchema: z.object({ description: z.string().optional() }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      registry.registerKindExtension({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "healthcheck",
        specSchema: z.array(z.object({ ref: z.string() })).optional(),
        reconcile: async () => {},
      });

      const described = registry.describeKinds();
      expect(described).toHaveLength(1);
      expect(described[0].extensions).toHaveLength(1);
      expect(described[0].extensions[0].namespace).toBe("healthcheck");
      expect(described[0].extensions[0].specSchema).toBeDefined();
    });

    it("skips kinds without a base definition", () => {
      const registry = createEntityKindRegistry();

      // Only register an extension — no base kind
      registry.registerKindExtension({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Orphaned",
        namespace: "test",
        specSchema: z.object({}).optional(),
        reconcile: async () => {},
      });

      const described = registry.describeKinds();
      expect(described).toHaveLength(0);
    });
  });

  describe("registerSpecSchemaDocumentation", () => {
    it("allows registering documentation for different field paths and multiple entries per path", () => {
      const registry = createEntityKindRegistry();

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck", label: "Healthcheck",
        specSchema: z.object({ config: z.unknown(), collectors: z.array(z.unknown()) }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      // Register two strategies for the 'config' field
      registry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        fieldPath: "config",
        variantId: "http-strat",
        label: "HTTP Strategy",
        description: "Configure HTTP health check",
        schema: z.object({ url: z.string() }),
      });

      registry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        fieldPath: "config",
        variantId: "dns-strat",
        label: "DNS Strategy",
        schema: z.object({ hostname: z.string() }), // no description
      });

      // Register a collector for 'collectors[].config'
      registry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        fieldPath: "collectors[].config",
        label: "Ping Collector",
        description: "Ping something",
        schema: z.object({ count: z.number() }),
        conditions: [{
          fieldPath: "config",
          variantIds: ["http-strat", "dns-strat"],
        }],
      });

      const described = registry.describeKinds();
      expect(described).toHaveLength(1);
      
      const docs = described[0].specSchemaDocumentation;
      expect(docs).toHaveLength(3);

      const configDocs = docs.filter(d => d.fieldPath === "config");
      expect(configDocs).toHaveLength(2);
      expect(configDocs[0].label).toBe("HTTP Strategy");
      expect(configDocs[0].variantId).toBe("http-strat");
      expect(configDocs[0].description).toBe("Configure HTTP health check");
      expect(configDocs[1].label).toBe("DNS Strategy");
      expect(configDocs[1].variantId).toBe("dns-strat");
      expect(configDocs[1].description).toBeUndefined();

      const collectorDocs = docs.filter(d => d.fieldPath === "collectors[].config");
      expect(collectorDocs).toHaveLength(1);
      expect(collectorDocs[0].label).toBe("Ping Collector");
      expect(collectorDocs[0].conditions).toBeDefined();
      expect(collectorDocs[0].conditions?.[0].variantIds).toEqual(["http-strat", "dns-strat"]);
    });

    it("allows registering docs before the kind itself is registered", () => {
      const registry = createEntityKindRegistry();

      registry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        fieldPath: "config",
        label: "HTTP Strategy",
        schema: z.object({ url: z.string() }),
      });

      // Base kind is missing, so describeKinds should skip it
      expect(registry.describeKinds()).toHaveLength(0);

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck", label: "Healthcheck",
        specSchema: z.object({ config: z.unknown() }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      // Now it should be included
      const described = registry.describeKinds();
      expect(described).toHaveLength(1);
      expect(described[0].specSchemaDocumentation).toHaveLength(1);
    });
  });

  describe("registerSpecSchemaDocumentationProvider", () => {
    it("invokes providers on every describe, reflecting current state", () => {
      const registry = createEntityKindRegistry();

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Automation", label: "Automation",
        specSchema: z.object({ actions: z.array(z.unknown()) }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      // A mutable source the provider reads — modelling a registry that is
      // populated AFTER the provider is registered.
      const source: Array<{ id: string }> = [];
      registry.registerSpecSchemaDocumentationProvider(() =>
        source.map((s) => ({
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Automation",
          fieldPath: "actions[].config",
          variantId: s.id,
          label: s.id,
          schema: z.object({}),
        })),
      );

      // Empty at first describe.
      expect(
        registry.describeKinds()[0].specSchemaDocumentation,
      ).toHaveLength(0);

      // Source populated later (e.g. another plugin's afterPluginsReady).
      source.push({ id: "jira" }, { id: "teams" });

      const docs = registry.describeKinds()[0].specSchemaDocumentation;
      expect(docs).toHaveLength(2);
      expect(docs.map((d) => d.variantId).sort()).toEqual(["jira", "teams"]);
      expect(docs[0].fieldPath).toBe("actions[].config");
    });

    it("merges provider docs with eagerly registered docs for the same kind", () => {
      const registry = createEntityKindRegistry();

      registry.register({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Automation", label: "Automation",
        specSchema: z.object({
          triggers: z.array(z.unknown()),
          actions: z.array(z.unknown()),
        }),
        reconcile: async () => ({ entityId: "test-id" }),
      });

      registry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Automation",
        fieldPath: "triggers[].config",
        variantId: "eager",
        label: "Eager",
        schema: z.object({}),
      });

      registry.registerSpecSchemaDocumentationProvider(() => [
        {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Automation",
          fieldPath: "actions[].config",
          variantId: "lazy",
          label: "Lazy",
          schema: z.object({}),
        },
      ]);

      const docs = registry.describeKinds()[0].specSchemaDocumentation;
      expect(docs.map((d) => d.variantId).sort()).toEqual(["eager", "lazy"]);
    });

    it("ignores provider docs whose kind has no base definition", () => {
      const registry = createEntityKindRegistry();

      registry.registerSpecSchemaDocumentationProvider(() => [
        {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Unregistered",
          fieldPath: "config",
          label: "X",
          schema: z.object({}),
        },
      ]);

      // No base definition for "Unregistered" → not described.
      expect(registry.describeKinds()).toHaveLength(0);
    });
  });
});

const reconcileContext: ReconcileContext = {
  logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  resolveEntityRef: async () => undefined,
  resolveSecretsBySchema: async ({ value }) => ({ resolved: value, warnings: [] }),
};
const envelope = (spec: Record<string, unknown> | undefined) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Widget",
  metadata: { name: "w" },
  spec,
});

describe("erasing kind definitions", () => {
  const specSchema = z.object({
    size: z.number(),
    color: z.string().default("blue"),
  });

  it("passes the authored spec to reconcile untransformed", async () => {
    const seen: unknown[] = [];
    const erased = eraseKindDefinition({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget", label: "Widget",
      specSchema,
      reconcile: async ({ entity }) => {
        seen.push(entity.spec);
        return { entityId: "id" };
      },
    });
    await erased.reconcile({
      entity: envelope({ size: 3 }),
      context: reconcileContext,
    });
    expect(seen).toEqual([{ size: 3 }]);
  });

  it("rejects a spec its schema does not accept", async () => {
    const erased = eraseKindDefinition({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget", label: "Widget",
      specSchema,
      reconcile: async () => ({ entityId: "id" }),
    });
    await expect(
      erased.reconcile({
        entity: envelope({ size: "big" }),
        context: reconcileContext,
      }),
    ).rejects.toThrow(/does not match its schema/);
  });

  it("parses an extension's value (defaults applied) before reconcile", async () => {
    const seen: unknown[] = [];
    const erased = eraseKindExtension({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget",
      namespace: "extra",
      specSchema: z.object({ on: z.boolean().default(true) }),
      reconcile: async ({ extensionSpec }) => {
        seen.push(extensionSpec);
      },
    });
    await erased.reconcile({
      entity: envelope({ extra: {} }),
      entityId: "id",
      extensionSpec: {},
      context: reconcileContext,
    });
    expect(seen).toEqual([{ on: true }]);
  });

  it("type level: reconcile reading a field the schema lacks does not compile", () => {
    const registry = createEntityKindRegistry();
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget", label: "Widget",
      specSchema,
      reconcile: async ({ entity }) => {
        // @ts-expect-error `weight` is not a field of the spec schema
        const weight: number = entity.spec.weight;
        return { entityId: String(weight) };
      },
    });
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget2", label: "Widget2",
      specSchema,
      reconcile: async ({ entity }) => {
        // @ts-expect-error `color` is optional as authored (it has a default): parse to read the default
        const color: string = entity.spec.color;
        return { entityId: color };
      },
      validate: ({ entity }) => {
        // @ts-expect-error validate also sees schema-rejected specs: the spec may be absent
        const size: unknown = entity.spec.size;
        return size === undefined ? [] : [];
      },
    });
    expect(true).toBe(true);
  });
});

describe("EntityKindRegistry ownership", () => {
  const owner = (pluginId: string) => ({ pluginId }) as unknown as PluginMetadata;
  const kindDef = (kind: string) => ({
    apiVersion: CHECKSTACK_API_VERSION,
    kind,
    label: kind,
    specSchema: z.object({}),
    reconcile: async () => ({ entityId: "x" }),
  });

  it("names both plugins when two plugins register the same kind", () => {
    const registry = createEntityKindRegistry();
    registry.register(kindDef("Thing"), owner("a"));
    expect(() => registry.register(kindDef("Thing"), owner("b"))).toThrow(
      /'a'.*'b'/,
    );
  });

  it("drops a plugin's kinds, extensions and documentation on uninstall", () => {
    const registry = createEntityKindRegistry();
    registry.register(kindDef("Base"), owner("base-owner"));
    registry.registerKindExtension(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Base",
        namespace: "ext",
        specSchema: z.object({}).optional(),
        reconcile: async () => {},
      },
      owner("ext-owner"),
    );
    registry.registerSpecSchemaDocumentation(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Base",
        fieldPath: "spec.x",
        label: "X",
        schema: z.string(),
      },
      owner("ext-owner"),
    );
    registry.register(kindDef("Other"), owner("other-owner"));

    unregisterAllRegistriesByOwner({ pluginId: "ext-owner" });
    const base = registry.describeKind({ kind: "Base" });
    expect(base?.extensions).toHaveLength(0);
    expect(base?.specSchemaDocumentation).toHaveLength(0);

    unregisterAllRegistriesByOwner({ pluginId: "base-owner" });
    expect(registry.describeKind({ kind: "Base" })).toBeUndefined();
    expect(registry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind: "Other" })).toBeDefined();
  });
});

describe("EntityKindRegistry namespaces and Text docs", () => {
  const owner = (pluginId: string): PluginMetadata => (testPluginMetadata({ pluginId }));
  const base = {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    label: "System",
    specSchema: z.object({ description: z.string().optional() }),
    reconcile: async () => ({ entityId: "id" }),
  };

  it("refuses an extension namespace that shadows a field of the kind's own spec", () => {
    const registry = createEntityKindRegistry();
    registry.register(base, owner("catalog"));
    registry.registerKindExtension(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "description",
        specSchema: z.string().optional(),
        reconcile: async () => {},
      },
      owner("rogue"),
    );
    expect(() =>
      registry.getMergedSpecSchema({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" }),
    ).toThrow(/plugin 'rogue'.*owned by plugin 'catalog'/);
  });

  it("names both plugins when a second plugin registers the same extension namespace", () => {
    const registry = createEntityKindRegistry();
    const extension = {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      namespace: "healthchecks",
      specSchema: z.array(z.string()).optional(),
      reconcile: async () => {},
    };
    registry.registerKindExtension(extension, owner("healthcheck"));
    expect(() => registry.registerKindExtension(extension, owner("rogue"))).toThrow(
      /'healthcheck'.*'rogue'/,
    );
  });

  it("resolves Text in kind docs, label and extension docs into plain served strings", () => {
    const registry = createEntityKindRegistry();
    const messages = defineMessages({
      plugin: { pluginId: "catalog" },
      messages: { summary: "A system", title: "Full" },
    });
    registry.register(
      {
        ...base,
        label: "System",
        icon: "Server",
        docs: {
          summary: messages.summary,
          description: "What a system is.",
          examples: [{ title: messages.title, yaml: "kind: System" }],
          minimalExample: "kind: System",
          notes: [messages.summary],
        },
      },
      owner("catalog"),
    );
    registry.registerKindExtension(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "groups",
        specSchema: z.array(z.string()).optional(),
        docs: {
          summary: messages.summary,
          description: "Groups.",
          example: "kind: System",
        },
        reconcile: async () => {},
      },
      owner("catalog"),
    );
    const described = registry.describeKind({ kind: "System" });
    expect(described?.label).toBe("System");
    expect(described?.icon).toBe("Server");
    expect(described?.docs?.summary).toBe("A system");
    expect(described?.docs?.examples[0]?.title).toBe("Full");
    expect(described?.docs?.notes).toEqual(["A system"]);
    expect(described?.extensions[0]?.docs?.summary).toBe("A system");
  });
});

describe("EntityKindRegistry reserved first-party namespace", () => {
  const firstParty = (pluginId: string): PluginMetadata => (testPluginMetadata({
    pluginId,
    firstParty: true,
  }));
  const thirdParty = (pluginId: string): PluginMetadata => (testPluginMetadata({
    pluginId,
    firstParty: false,
  }));
  const systemKind = {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    label: "System",
    specSchema: z.object({ description: z.string().optional() }),
    reconcile: async () => ({ entityId: "id" }),
  };

  function setup() {
    const registry = createEntityKindRegistry();
    registry.register(systemKind, firstParty("catalog"));
    return registry;
  }

  it("rejects a third-party plugin registering a first-party kind, with a clear error", () => {
    const registry = setup();
    expect(() =>
      registry.register({ ...systemKind, kind: "System", label: "System", }, thirdParty("acme")),
    ).toThrow(/third-party plugin and cannot register a kind named like the first-party kind "System"/);
  });

  it("rejects a name that impersonates a first-party kind (case and separators)", () => {
    const registry = setup();
    expect(() =>
      registry.register({ ...systemKind, kind: "S-ystem", label: "S-ystem", }, thirdParty("acme")),
    ).toThrow(/first-party kind "System"/);
    expect(() =>
      registry.register({ ...systemKind, kind: "SYSTEM", label: "SYSTEM", }, thirdParty("acme")),
    ).toThrow(/reserved/);
  });

  it("lets a third-party plugin register a kind that does not look like a first-party one", () => {
    const registry = setup();
    registry.register({ ...systemKind, kind: "Widget", label: "Widget", }, thirdParty("acme"));
    expect(
      registry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind: "Widget" }),
    ).toBeDefined();
  });

  it("lets a third-party plugin extend a first-party kind under its own namespace", () => {
    const registry = setup();
    registry.registerKindExtension(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "acme-pagerduty",
        specSchema: z.object({ service: z.string() }).optional(),
        reconcile: async () => {},
      },
      thirdParty("acme-pagerduty"),
    );
    expect(
      registry.getExtensions({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" }),
    ).toHaveLength(1);
    expect(
      registry.getMergedSpecSchema({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" })
        .safeParse({ "acme-pagerduty": { service: "s" } }).success,
    ).toBe(true);
  });

  it("rejects a third-party extension namespace that is not its own", () => {
    const registry = setup();
    expect(() =>
      registry.registerKindExtension(
        {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "System",
          namespace: "healthchecks",
          specSchema: z.unknown(),
          reconcile: async () => {},
        },
        thirdParty("acme"),
      ),
    ).toThrow(/its extension namespace must be its plugin id or start with "acme-"/);
  });

  it("rejects a third-party namespace that shadows a first-party extension namespace", () => {
    const registry = setup();
    registry.registerKindExtension(
      {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "acme",
        specSchema: z.unknown(),
        reconcile: async () => {},
      },
      firstParty("acme"),
    );
    expect(() =>
      registry.registerKindExtension(
        {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "System",
          namespace: "acme",
          specSchema: z.unknown(),
          reconcile: async () => {},
        },
        thirdParty("acme"),
      ),
    ).toThrow(/first-party namespace "acme"/);
  });

  it("rejects a third-party namespace that shadows a field of the kind's own spec", () => {
    const registry = createEntityKindRegistry();
    registry.register(
      { ...systemKind, specSchema: z.object({ acme: z.string().optional() }) },
      firstParty("catalog"),
    );
    expect(() =>
      registry.registerKindExtension(
        {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "System",
          namespace: "acme",
          specSchema: z.unknown(),
          reconcile: async () => {},
        },
        thirdParty("acme"),
      ),
    ).toThrow(/already a field of the kind's own spec/);
  });

  it("a first-party plugin that loads later takes its name back from a third-party plugin", () => {
    const registry = createEntityKindRegistry();
    registry.register({ ...systemKind, kind: "Dashboard", label: "Dashboard", }, thirdParty("acme"));
    registry.register({ ...systemKind, kind: "Dashboard", label: "Dashboard", }, firstParty("dashboards"));
    expect(registry.displacedRegistrations()).toEqual([
      { what: "kind", name: "Dashboard", pluginId: "acme", displacedBy: "dashboards" },
    ]);
    expect(registry.getKinds()).toHaveLength(1);
  });

  it("applies the rules only when the host marked the plugin third-party", () => {
    const registry = setup();
    // No marker (unit tests, harnesses): the usual duplicate check still applies.
    expect(() =>
      registry.register({ ...systemKind }, testPluginMetadata({ pluginId: "other" })),
    ).toThrow(/already registered|catalog/i);
  });
});
