import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import { definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import {
  fakeReader,
  lookupOf,
  sampleCatalog,
} from "./fake-target-providers";
import { createOutcomeRegistry } from "./outcome-registry";
import { previewTarget, searchTargetOptions } from "./target-preview";
import { createCallerTargetReader } from "./target-reader";
import { entityKind } from "@checkstack/common";

const outcomeRegistryWith = (
  instancesFor?: (input: {
    systemIds: ReadonlyArray<string>;
    environmentIds?: ReadonlyArray<string>;
    excludeEnvironmentIds?: ReadonlyArray<string>;
  }) => Promise<string[]>,
) => {
  const registry = createOutcomeRegistry();
  registry.register(
    {
      id: "system_becomes_unhealthy",
      shape: "state",
      domain: "health",
      label: "System goes down",
      entityKind: entityKind("health"),
      targetDimensions: ["systems", "groups", "environments"],
      latestInstanceFor: async ({ systemId }) => systemId,
      holds: () => true,
      anchor: ({ entityId }) => ({ systemIds: [entityId] }),
      instancesFor,
    },
    definePluginMetadata(testPluginMetadata({ pluginId: "healthcheck" })),
  );
  return registry;
};

describe("searchTargetOptions", () => {
  it("says so when no provider serves the dimension", async () => {
    const result = await searchTargetOptions({
      input: { dimension: "teams", query: "", limit: 10 },
      providers: lookupOf([]),
      reader: fakeReader,
    });
    expect(result).toMatchObject({ available: false, options: [] });
    expect(result.message).toContain("teams");
  });

  it("returns only options the reader can see, trimmed and capped", async () => {
    const catalog = sampleCatalog({ readable: new Set(["g_pay"]) });
    const result = await searchTargetOptions({
      input: { dimension: "groups", query: "  ", limit: 5 },
      providers: lookupOf(Object.values(catalog)),
      reader: fakeReader,
    });
    expect(result).toEqual({
      dimension: "groups",
      available: true,
      options: [{ id: "g_pay", name: "Payments" }],
    });
  });
});

describe("searchTargetOptions by id", () => {
  it("names the given ids the reader can see, in order, without unknown or unreadable ones", async () => {
    const catalog = sampleCatalog({ readable: new Set(["g_pay", "g_web"]) });
    const result = await searchTargetOptions({
      input: {
        dimension: "groups",
        query: "ignored",
        limit: 1,
        ids: ["g_web", "g_gone", "g_pay", "g_web"],
      },
      providers: lookupOf(Object.values(catalog)),
      reader: fakeReader,
    });
    expect(result.options).toEqual([
      { id: "g_web", name: "Web" },
      { id: "g_pay", name: "Payments" },
    ]);
    const hidden = await searchTargetOptions({
      input: { dimension: "groups", query: "", limit: 5, ids: ["g_web"] },
      providers: lookupOf(Object.values(sampleCatalog({ readable: new Set() }))),
      reader: fakeReader,
    });
    expect(hidden.options).toEqual([]);
  });
});

describe("previewTarget", () => {
  it("is empty and says so without providers", async () => {
    const result = await previewTarget({
      input: { target: { systems: ["s1"] } },
      providers: lookupOf([]),
      outcomes: createOutcomeRegistry(),
      reader: fakeReader,
      hasProviders: false,
    });
    expect(result.available).toBe(false);
    expect(result.systemCount).toBe(0);
    expect(result.message).toContain("No installed plugin");
  });

  it("lists matching systems by name, hidden count and part summaries", async () => {
    const catalog = sampleCatalog({
      readable: new Set(["s1", "s3", "g_pay", "e_prod"]),
    });
    const result = await previewTarget({
      input: { target: { groups: ["g_pay"], environments: ["e_prod"] } },
      providers: lookupOf(Object.values(catalog)),
      outcomes: createOutcomeRegistry(),
      reader: fakeReader,
      hasProviders: true,
    });
    expect(result.available).toBe(true);
    expect(result.systems).toEqual([
      { id: "s1", name: "System s1" },
      { id: "s3", name: "System s3" },
    ]);
    expect(result.systemCount).toBe(2);
    expect(result.hiddenCount).toBe(0);
    expect(result.truncated).toBe(false);
    expect(result.dimensions.map((d) => d.summary)).toEqual([
      "Group Payments: 3 systems.",
      "Only in environment Production: 4 systems.",
    ]);
    expect(result.instanceCount).toBeUndefined();
    expect(result.issues).toEqual([]);
  });

  it("counts hidden systems and never names them", async () => {
    const catalog = sampleCatalog({ readable: new Set(["s1", "g_pay"]) });
    const result = await previewTarget({
      input: { target: { groups: ["g_pay"] } },
      providers: lookupOf(Object.values(catalog)),
      outcomes: createOutcomeRegistry(),
      reader: fakeReader,
      hasProviders: true,
    });
    expect(result.systems).toEqual([{ id: "s1", name: "System s1" }]);
    expect(result.hiddenCount).toBe(2);
  });

  it("applies the outcome's dimensions and counts its instances", async () => {
    const calls: unknown[] = [];
    const result = await previewTarget({
      input: {
        target: { groups: ["g_pay"], exclude: { environments: ["e_stage"] } },
        outcomeId: "healthcheck.system_becomes_unhealthy",
      },
      providers: lookupOf(Object.values(sampleCatalog())),
      outcomes: outcomeRegistryWith(async (input) => {
        calls.push(input);
        return input.systemIds.map((id) => `${id}::prod`);
      }),
      reader: fakeReader,
      hasProviders: true,
    });
    expect(result.instanceCount).toBe(3);
    expect(calls).toEqual([
      {
        systemIds: ["s1", "s2", "s3"],
        environmentIds: undefined,
        excludeEnvironmentIds: ["e_stage"],
      },
    ]);
  });

  it("reports an unsupported dimension and skips the instance count", async () => {
    const result = await previewTarget({
      input: {
        target: { teams: ["t_sre"] },
        outcomeId: "healthcheck.system_becomes_unhealthy",
      },
      providers: lookupOf(Object.values(sampleCatalog())),
      outcomes: outcomeRegistryWith(async () => ["x"]),
      reader: fakeReader,
      hasProviders: true,
    });
    expect(result.issues.map((i) => i.path)).toEqual([["target", "teams"]]);
    expect(result.instanceCount).toBeUndefined();
    expect(result.dimensions[0]?.summary).toContain("not used");
  });

  it("reports an unknown outcome id", async () => {
    const result = await previewTarget({
      input: { target: { systems: ["s1"] }, outcomeId: "nope.nothing" },
      providers: lookupOf(Object.values(sampleCatalog())),
      outcomes: createOutcomeRegistry(),
      reader: fakeReader,
      hasProviders: true,
    });
    expect(result.issues[0]?.path).toEqual(["outcomeId"]);
    expect(result.systemCount).toBe(1);
  });
});

describe("createCallerTargetReader", () => {
  const client = (label: string) =>
    ({ label, forPlugin: () => undefined }) as unknown as RpcClient;
  const readerFor = createCallerTargetReader({
    rpcClient: client("trusted"),
    rpcClientAs: async ({ applicationId }) => client(`app:${applicationId}`),
    rpcClientAsUser: async ({ userId }) => client(`user:${userId}`),
  });
  const labelOf = (reader: { rpcClient: RpcClient } | undefined) =>
    (reader?.rpcClient as unknown as { label: string } | undefined)?.label;

  it("binds the reader to the caller", async () => {
    expect(labelOf(await readerFor({ type: "user", id: "u1" }))).toBe("user:u1");
    expect(
      labelOf(await readerFor({ type: "application", id: "a1", name: "bot" })),
    ).toBe("app:a1");
    expect(labelOf(await readerFor({ type: "service", pluginId: "x" }))).toBe(
      "trusted",
    );
  });

  it("returns no reader for an anonymous caller", async () => {
    expect(await readerFor(undefined)).toBeUndefined();
  });
});

describe("previewTarget: this run's system", () => {
  const catalog = sampleCatalog();
  const run = (input: Parameters<typeof previewTarget>[0]["input"]) =>
    previewTarget({
      input,
      providers: lookupOf(Object.values(catalog)),
      outcomes: outcomeRegistryWith(),
      reader: fakeReader,
      hasProviders: true,
    });

  it("says it resolves when the automation runs, without an example run", async () => {
    const result = await run({
      target: { subject: true, environments: ["e_prod"] },
      outcomeId: "healthcheck.system_becomes_unhealthy",
    });
    expect(result.subject).toEqual({
      resolved: false,
      summary: "This run's system (resolved when the automation runs).",
    });
    expect(result.environmentScope).toEqual({ include: ["e_prod"], exclude: [] });
    expect(result.issues).toEqual([]);
  });

  it("shows what it resolved to in the example run, scoped by environments", async () => {
    const result = await run({
      target: { subject: true, environments: ["e_prod"] },
      outcomeId: "healthcheck.system_becomes_unhealthy",
      subjectSystems: ["s1", "s2"],
    });
    // s2 is staging, so only s1 remains.
    expect(result.systems).toEqual([{ id: "s1", name: "System s1" }]);
    expect(result.subject).toEqual({
      resolved: true,
      summary: "In the example run, this run's system is System s1.",
    });
  });

  it("an example run without a system says so", async () => {
    const result = await run({ target: { subject: true }, subjectSystems: [] });
    expect(result.subject?.summary).toContain("The example run has no system");
  });
});
