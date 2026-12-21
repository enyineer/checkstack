import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import type {
  HealthCheckRegistry,
  CollectorRegistry,
  RegisteredStrategy,
  RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";
import { defineCollectorResult, testPluginMetadata } from "@checkstack/common";
import {
  healthResultJSONPath,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import {
  collectConfigurationIssues,
  findCollectorDuplicate,
  collectDuplicateKeys,
} from "./validate-configuration";

/**
 * Build a minimal `Versioned` config wrapper from a single zod schema. The
 * real registry wraps strategy/collector configs in a versioning chain; for
 * validation we only exercise `parseStrictAssumingV1`, which for a v1-only
 * chain is a strict parse of the supplied schema.
 */
function versionedFrom<T>(schema: z.ZodType<T>): Versioned<T> {
  return new Versioned<T>({ version: 1, schema });
}

// A strategy config with a required, typed `url` field. The lightweight
// "required-field present" check only looks at key presence, so a wrong TYPE
// (number instead of string) or an unknown key slips past it — but the strict
// migrate-then-validate path rejects both.
const strategyConfigSchema = z.object({
  url: z.string().url(),
  timeout: z.number().int().min(1).default(5000),
});

const collectorConfigSchema = z.object({
  path: z.string().min(1),
});

type CheckDuplicate = (params: {
  config: unknown;
  strategyConfig: Record<string, unknown>;
  existingConfigurationId?: string;
}) => Promise<{ path: Array<string | number>; message: string } | undefined>;

function makeRegistries({
  validateConfig,
  checkDuplicate,
  resultContract = defineCollectorResult({ schema: z.object({}), assertable: {} }),
}: {
  resultContract?: RegisteredCollector["collector"]["resultContract"];
  checkDuplicate?: CheckDuplicate;
  validateConfig?: (params: {
    config: unknown;
    strategyConfig: Record<string, unknown>;
  }) => Promise<Array<{ path: Array<string | number>; message: string }>>;
} = {}): {
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
} {
  const strategy = {
    id: "http",
    displayName: "HTTP",
    config: versionedFrom(strategyConfigSchema),
    aggregatedResult: {} as RegisteredStrategy["strategy"]["aggregatedResult"],
    createClient: async () => {
      throw new Error("not used");
    },
    mergeResult: () => ({}),
  } as unknown as RegisteredStrategy["strategy"];

  const registeredStrategy: RegisteredStrategy = {
    strategy,
    ownerPluginId: "healthcheck-http",
    qualifiedId: "healthcheck-http.http",
  };

  const collector = {
    displayName: "File",
    description: "reads a file",
    config: versionedFrom(collectorConfigSchema),
    result: { schema: resultContract.schema },
    resultContract,
    supportedPlugins: [{ pluginId: "healthcheck-http" }],
    validateConfig,
    checkDuplicate,
  } as unknown as RegisteredCollector["collector"];

  const registeredCollector: RegisteredCollector = {
    qualifiedId: "collector-file.file",
    collector,
    ownerPlugin: testPluginMetadata({ pluginId: "collector-file" }),
  };

  const registry: HealthCheckRegistry = {
    getStrategy: (id) =>
      id === registeredStrategy.qualifiedId ? strategy : undefined,
    getStrategies: () => [strategy],
    getStrategiesWithMeta: () => [registeredStrategy],
  };

  const collectorRegistry: CollectorRegistry = {
    getCollector: (id) =>
      id === registeredCollector.qualifiedId ? registeredCollector : undefined,
    getCollectorsForPlugin: () => [registeredCollector],
    getCollectors: () => [registeredCollector],
  };

  return { registry, collectorRegistry };
}

describe("collectConfigurationIssues: assertions", () => {
  const resultContract = defineCollectorResult({
    schema: z.object({
      statusCode: z.number(),
      body: healthResultJSONPath({}),
    }),
    assertable: {
      statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
      body: { label: "Response body", symptom: "had an unexpected value", kind: "json" },
    },
  });
  const check = (assertions: NonNullable<CollectorConfigEntry["assertions"]>) => {
    const { registry, collectorRegistry } = makeRegistries({ resultContract });
    return collectConfigurationIssues({
      input: {
        name: "a",
        strategyId: "healthcheck-http.http",
        config: { url: "https://example.test" },
        intervalSeconds: 60,
        collectors: [
          {
            id: "c1",
            collectorId: "collector-file.file",
            config: { path: "/tmp/x" },
            assertions,
          },
        ],
      },
      registry,
      collectorRegistry,
    });
  };

  it("accepts a declared field and any JSONPath below a declared JSON field", async () => {
    expect(
      await check([
        { field: "statusCode", operator: "equals", value: 200 },
        { field: "body.$", jsonPath: "$.data[0].id", operator: "exists" },
        { field: "body", jsonPath: "$.ok", operator: "equals", value: "true" },
      ]),
    ).toEqual([]);
  });

  it("rejects a field that is not declared assertable, with the path and the fix", async () => {
    const issues = await check([
      { field: "status", operator: "equals", value: 200 },
      { field: "statusCode.$", jsonPath: "$.x", operator: "exists" },
      { field: "statusCode", operator: "contains", value: "2" },
    ]);
    expect(issues.map((issue) => issue.path)).toEqual([
      ["collectors", 0, "assertions", 0, "field"],
      ["collectors", 0, "assertions", 1, "jsonPath"],
      ["collectors", 0, "assertions", 2, "operator"],
    ]);
    expect(issues[0]?.message).toContain("Use one of: statusCode, body");
    expect(issues[0]?.message).toContain('use field "body" with a jsonPath');
    expect(issues[1]?.message).toContain("is not JSON");
  });
});

describe("collectConfigurationIssues", () => {
  it("returns no issues for a fully valid configuration", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "valid",
        strategyId: "healthcheck-http.http",
        config: { url: "https://example.test" },
        intervalSeconds: 60,
        collectors: [
          {
            id: "c1",
            collectorId: "collector-file.file",
            config: { path: "/tmp/x" },
          },
        ],
      },
      registry,
      collectorRegistry,
    });
    expect(issues).toEqual([]);
  });

  it("rejects an unknown strategy id", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "x",
        strategyId: "healthcheck-http.nope",
        config: { url: "https://example.test" },
        intervalSeconds: 60,
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBe(1);
    expect(issues[0].path).toEqual(["strategyId"]);
    expect(issues[0].message).toContain("Unknown");
  });

  it("rejects an unknown collector id", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "x",
        strategyId: "healthcheck-http.http",
        config: { url: "https://example.test" },
        intervalSeconds: 60,
        collectors: [
          { id: "c1", collectorId: "collector-file.ghost", config: {} },
        ],
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBe(1);
    expect(issues[0].path).toEqual(["collectors", 0, "collectorId"]);
  });

  // The key deep-vs-lightweight test: `url` IS present (so the old
  // required-field check passes) but holds the wrong TYPE. Only the strict
  // migrate-then-validate path catches it.
  it("rejects a deep field/type error the presence check would miss", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "x",
        strategyId: "healthcheck-http.http",
        // `url` present but a number, not a URL string.
        config: { url: 12345 },
        intervalSeconds: 60,
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].path[0]).toBe("config");
  });

  // Strict parse also rejects unknown/typo'd keys, which a presence check
  // (only asserting required keys EXIST) cannot.
  it("rejects an unknown/typo'd strategy config key", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "x",
        strategyId: "healthcheck-http.http",
        config: { url: "https://example.test", tiemout: 5 },
        intervalSeconds: 60,
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].path[0]).toBe("config");
  });

  it("rejects a deep collector config error", async () => {
    const { registry, collectorRegistry } = makeRegistries();
    const issues = await collectConfigurationIssues({
      input: {
        name: "x",
        strategyId: "healthcheck-http.http",
        config: { url: "https://example.test" },
        intervalSeconds: 60,
        collectors: [
          // `path` present but empty string -> violates min(1).
          { id: "c1", collectorId: "collector-file.file", config: { path: "" } },
        ],
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].path.slice(0, 2)).toEqual(["collectors", 0]);
  });
});

describe("collectConfigurationIssues - collector semantic validation", () => {
  const input = {
    name: "semantic",
    strategyId: "healthcheck-http.http",
    config: { url: "https://example.test" },
    intervalSeconds: 60,
    collectors: [
      {
        id: "c1",
        collectorId: "collector-file.file",
        config: { path: "/tmp/x" },
      },
    ],
  };

  it("prefixes a collector's semantic issues with its config path", async () => {
    const seen: Array<{ config: unknown; strategyConfig: unknown }> = [];
    const { registry, collectorRegistry } = makeRegistries({
      validateConfig: async ({ config, strategyConfig }) => {
        seen.push({ config, strategyConfig });
        return [{ path: ["path"], message: "file does not exist" }];
      },
    });
    const issues = await collectConfigurationIssues({
      input,
      registry,
      collectorRegistry,
    });
    expect(issues).toEqual([
      {
        path: ["collectors", 0, "config", "path"],
        message: "file does not exist",
      },
    ]);
    // Receives the PARSED collector config and the raw strategy config.
    expect(seen).toEqual([
      { config: { path: "/tmp/x" }, strategyConfig: input.config },
    ]);
  });

  it("does not run semantic validation when the schema parse already failed", async () => {
    let called = false;
    const { registry, collectorRegistry } = makeRegistries({
      validateConfig: async () => {
        called = true;
        return [];
      },
    });
    const issues = await collectConfigurationIssues({
      input: {
        ...input,
        collectors: [
          { id: "c1", collectorId: "collector-file.file", config: {} },
        ],
      },
      registry,
      collectorRegistry,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(called).toBe(false);
  });

  it("treats a throwing validator as no verdict (no issues)", async () => {
    const { registry, collectorRegistry } = makeRegistries({
      validateConfig: async () => {
        throw new Error("database unreachable");
      },
    });
    const issues = await collectConfigurationIssues({
      input,
      registry,
      collectorRegistry,
    });
    expect(issues).toEqual([]);
  });
});

describe("duplicate guard", () => {
  const duplicateIssue = {
    path: ["path"],
    message: "A check for this file already exists.",
  };
  const input = {
    name: "dup",
    strategyId: "healthcheck-http.http",
    config: { url: "https://example.test" },
    intervalSeconds: 60,
    collectors: [
      { id: "c1", collectorId: "collector-file.file", config: { path: "/tmp/x" } },
    ],
  };

  it("reports a duplicate from validateConfiguration with the collector path", async () => {
    const seen: Array<string | undefined> = [];
    const { registry, collectorRegistry } = makeRegistries({
      checkDuplicate: async ({ existingConfigurationId }) => {
        seen.push(existingConfigurationId);
        return duplicateIssue;
      },
    });
    const issues = await collectConfigurationIssues({
      input: { ...input, existingConfigurationId: "self" },
      registry,
      collectorRegistry,
    });
    expect(issues).toEqual([
      {
        path: ["collectors", 0, "config", "path"],
        message: "A check for this file already exists.",
      },
    ]);
    // An edit tells the guard which check it is, so it never collides with itself.
    expect(seen).toEqual(["self"]);
  });

  it("finds the duplicate a create would make", async () => {
    const { collectorRegistry } = makeRegistries({
      checkDuplicate: async () => duplicateIssue,
    });
    expect(
      await findCollectorDuplicate({
        strategyConfig: input.config,
        collectors: input.collectors,
        collectorRegistry,
      }),
    ).toEqual({
      path: ["collectors", 0, "config", "path"],
      message: "A check for this file already exists.",
    });
  });

  it("collects the duplicate keys the create and update paths lock on", async () => {
    const { collectorRegistry } = makeRegistries({});
    const matched = collectorRegistry.getCollector("collector-file.file");
    if (!matched) throw new Error("collector missing");
    (matched.collector as { duplicateKey?: unknown }).duplicateKey = ({
      config,
    }: {
      config: { path: string };
    }) => `file:${config.path}`;
    expect(
      await collectDuplicateKeys({
        strategyConfig: input.config,
        collectors: [
          ...input.collectors,
          { collectorId: "collector-file.file", config: { bad: 1 } },
          { collectorId: "unknown.collector", config: {} },
        ],
        collectorRegistry,
      }),
    ).toEqual(["collector-file.file:file:/tmp/x"]);
  });

  it("finds nothing without a duplicate, without a guard or for an invalid collector config", async () => {
    const none = makeRegistries({ checkDuplicate: async () => undefined });
    expect(
      await findCollectorDuplicate({
        strategyConfig: input.config,
        collectors: input.collectors,
        collectorRegistry: none.collectorRegistry,
      }),
    ).toBeUndefined();
    const unguarded = makeRegistries();
    expect(
      await findCollectorDuplicate({
        strategyConfig: input.config,
        collectors: input.collectors,
        collectorRegistry: unguarded.collectorRegistry,
      }),
    ).toBeUndefined();
    const guarded = makeRegistries({ checkDuplicate: async () => duplicateIssue });
    expect(
      await findCollectorDuplicate({
        strategyConfig: input.config,
        collectors: [{ id: "c1", collectorId: "collector-file.file", config: {} }],
        collectorRegistry: guarded.collectorRegistry,
      }),
    ).toBeUndefined();
  });

  it("treats a throwing guard as no duplicate", async () => {
    const { registry, collectorRegistry } = makeRegistries({
      checkDuplicate: async () => {
        throw new Error("lookup failed");
      },
    });
    expect(
      await collectConfigurationIssues({ input, registry, collectorRegistry }),
    ).toEqual([]);
    expect(
      await findCollectorDuplicate({
        strategyConfig: input.config,
        collectors: input.collectors,
        collectorRegistry,
      }),
    ).toBeUndefined();
  });
});
