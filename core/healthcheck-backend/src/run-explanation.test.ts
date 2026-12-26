import { z } from "zod";
import { describe, expect, it } from "bun:test";
import {
  urlForInstanceName,
  type CollectorRegistry,
  type RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import {
  describeCollectorInstance,
  envelopeCollectorsFor,
  MAX_INSTANCE_LABEL_CHARS,
  resolveInstanceTexts,
  withRunExplanations,
  type ExplainedCheck,
} from "./run-explanation";

const configSchema = z.object({ url: z.string(), method: z.enum(["GET", "POST"]) });
const resultSchema = z.object({ statusCode: z.number() });

/** A minimal HTTP-like collector (the real one lives in a plugin). */
const http = {
  id: "request",
  label: "HTTP request",
  instanceNoun: { singular: "request", plural: "requests" },
  allowMultiple: true,
  config: new Versioned({ version: 1, schema: configSchema }),
  result: new Versioned({ version: 1, schema: resultSchema }),
  resultContract: defineCollectorResult({
    schema: resultSchema,
    assertable: { statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" } },
  }),
  describeInstance: ({ config }: { config: z.infer<typeof configSchema> | undefined }) => {
    const url = urlForInstanceName({ url: config?.url });
    return config && url ? `${config.method} ${url}` : undefined;
  },
};

const registered = {
  qualifiedId: "healthcheck-http.request",
  collector: http,
  ownerPlugin: { pluginId: "healthcheck-http" },
} as unknown as RegisteredCollector;

const registry: Pick<CollectorRegistry, "getCollector"> = {
  getCollector: (id) => (id === "healthcheck-http.request" ? registered : undefined),
};

const entry = (id: string, url: string) => ({
  id,
  collectorId: "healthcheck-http.request",
  config: { url, method: "GET" },
  assertions: [],
});

describe("describeCollectorInstance", () => {
  it("names an HTTP request by method and URL, without credentials or query", async () => {
    expect(
      await describeCollectorInstance({
        registered,
        config: { url: "https://user:pw@api.example.com/health?token=abc", method: "POST" },
        result: undefined,
      }),
    ).toBe("POST https://api.example.com/health");
  });

  it("is undefined for a config of another shape", async () => {
    expect(await describeCollectorInstance({ registered, config: { nope: 1 }, result: undefined })).toBeUndefined();
  });

  it("clips a long name", async () => {
    const name = await describeCollectorInstance({
      registered,
      config: { url: `https://example.com/${"a".repeat(200)}`, method: "GET" },
      result: undefined,
    });
    expect(name?.length).toBe(MAX_INSTANCE_LABEL_CHARS);
  });
});

describe("envelopeCollectorsFor", () => {
  it("names each configured item in config order, and keeps a stored item the config dropped", async () => {
    const infos = await envelopeCollectorsFor({
      entries: [entry("a", "https://a.test/ok"), entry("b", "https://b.test/health")],
      result: {
        metadata: {
          collectors: {
            b: { _collectorId: "healthcheck-http.request", statusCode: 404 },
            gone: { _collectorId: "healthcheck-http.request", statusCode: 200 },
          },
        },
      },
      collectorRegistry: registry,
    });
    expect(infos.map((info) => [info.entryId, info.instanceLabel, info.order])).toEqual([
      ["a", "GET https://a.test/ok", 0],
      ["b", "GET https://b.test/health", 1],
      ["gone", undefined, undefined],
    ]);
    expect(infos[0]?.label).toBe("HTTP request");
    expect(infos[0]?.contract?.assertable.some((field) => field.label === "Status code")).toBe(true);
  });
});

const checks = (collectors: ExplainedCheck["collectors"]) =>
  new Map<string, ExplainedCheck>([["c1", { strategyId: "healthcheck-http.http", config: {}, collectors }]]);
const noStrategies = { getStrategy: () => undefined };

describe("withRunExplanations", () => {
  it("explains each run against its own check's collectors", async () => {
    const [run] = await withRunExplanations({
      runs: [
        {
          id: "r1",
          configurationId: "c1",
          result: {
            status: "unhealthy",
            metadata: {
              collectors: {
                a: { _collectorId: "healthcheck-http.request", statusCode: 200 },
                b: {
                  _collectorId: "healthcheck-http.request",
                  statusCode: 404,
                  _assertions: [
                    {
                      key: "statusCode|equals|200",
                      field: "statusCode",
                      operator: "equals",
                      value: "200",
                      valueType: "number",
                      passed: false,
                      state: "fail",
                      actual: "404",
                      ruleId: "rb",
                    },
                  ],
                  _verdict: { verdict: "unhealthy", decidedBy: ["rb"], groups: [] },
                },
              },
            },
          },
        },
      ],
      checksById: checks([entry("a", "https://x.test/ok"), entry("b", "https://x.test/health")]),
      strategyRegistry: noStrategies,
      collectorRegistry: registry,
    });
    expect(run?.explanation.headline).toBe("GET https://x.test/health: status code 404, expected 200");
    expect(run?.explanation.items.map((item) => item.label)).toEqual([
      "GET https://x.test/ok",
      "GET https://x.test/health",
    ]);
  });
});

// ─── Old pattern runs: name from the CURRENT config ─────────────────────────

const patternConfigSchema = z.object({ patternId: z.string() });
const patternResultSchema = z.object({
  occurrenceCount: z.number(),
  pattern: z.string().optional(),
});
const TEMPLATES = new Map([
  ["pat-1", "Player <*> joined the game"],
  ["pat-2", "Player <*> was kicked"],
]);

let resolveCalls = 0;

/** A pattern-like collector: names an instance from the result, else the CURRENT config. */
const pattern = {
  id: "pattern-occurrence",
  label: "Pattern occurrence",
  instanceNoun: { singular: "pattern", plural: "patterns" },
  allowMultiple: true,
  config: new Versioned({ version: 1, schema: patternConfigSchema }),
  result: new Versioned({ version: 1, schema: patternResultSchema }),
  resultContract: defineCollectorResult({
    schema: patternResultSchema,
    assertable: { occurrenceCount: { label: "Occurrences", symptom: "had an unexpected value", kind: "number" } },
  }),
  describeInstance: ({
    result,
    instanceText,
  }: {
    result: z.infer<typeof patternResultSchema> | undefined;
    instanceText?: string;
  }) => {
    const value = result?.pattern ?? instanceText;
    return value ? `“${value}” pattern` : undefined;
  },
  resolveInstanceText: async ({
    configs,
  }: {
    configs: ReadonlyArray<z.infer<typeof patternConfigSchema> | undefined>;
  }) => {
    resolveCalls += 1;
    return configs.map((config) => (config ? TEMPLATES.get(config.patternId) : undefined));
  },
};

const patternRegistered = {
  qualifiedId: "logstream.pattern-occurrence",
  collector: pattern,
  ownerPlugin: { pluginId: "logstream" },
} as unknown as RegisteredCollector;

const patternRegistry: Pick<CollectorRegistry, "getCollector"> = {
  getCollector: (id) => (id === "logstream.pattern-occurrence" ? patternRegistered : undefined),
};

const patternEntry = (id: string, patternId: string) => ({
  id,
  collectorId: "logstream.pattern-occurrence",
  config: { patternId },
  assertions: [],
});

/** A failing rule on `occurrenceCount` as the evaluator stores it. */
const failingRule = (ruleId: string) => ({
  key: "occurrenceCount|equals|0",
  field: "occurrenceCount",
  operator: "equals",
  value: "0",
  valueType: "number",
  passed: false,
  state: "fail",
  actual: "1",
  ruleId,
});

const storedItem = (ruleId: string, extra: Record<string, unknown>) => ({
  _collectorId: "logstream.pattern-occurrence",
  occurrenceCount: 1,
  _assertions: [failingRule(ruleId)],
  _verdict: { verdict: "unhealthy", decidedBy: [ruleId], groups: [] },
  ...extra,
});

describe("naming an old pattern run from the CURRENT config", () => {
  it("prefers the result's own pattern when it is present", async () => {
    const infos = await envelopeCollectorsFor({
      entries: [patternEntry("a", "pat-1")],
      result: {
        metadata: {
          collectors: { a: storedItem("ra", { pattern: "Player <*> was kicked" }) },
        },
      },
      collectorRegistry: patternRegistry,
    });
    expect(infos[0]?.instanceLabel).toBe("“Player <*> was kicked” pattern");
  });

  it("falls back to the CURRENT config's pattern when the result lacks it", async () => {
    const infos = await envelopeCollectorsFor({
      entries: [patternEntry("a", "pat-1")],
      result: { metadata: { collectors: { a: storedItem("ra", {}) } } },
      collectorRegistry: patternRegistry,
    });
    expect(infos[0]?.instanceLabel).toBe("“Player <*> joined the game” pattern");
  });

  it("keeps the numbered name when the configured collector was removed", async () => {
    const infos = await envelopeCollectorsFor({
      entries: [],
      result: { metadata: { collectors: { gone: storedItem("ra", {}) } } },
      collectorRegistry: patternRegistry,
    });
    expect(infos[0]?.instanceLabel).toBeUndefined();
  });

  it("resolves the config texts once per collector, not per instance (no N+1)", async () => {
    resolveCalls = 0;
    const texts = await resolveInstanceTexts({
      entries: [patternEntry("a", "pat-1"), patternEntry("b", "pat-2"), patternEntry("c", "pat-1")],
      collectorRegistry: patternRegistry,
    });
    expect(resolveCalls).toBe(1);
    expect([...texts]).toEqual([
      ["a", "Player <*> joined the game"],
      ["b", "Player <*> was kicked"],
      ["c", "Player <*> joined the game"],
    ]);
  });

  it("names every old item in the explanation", async () => {
    const [run] = await withRunExplanations({
      runs: [
        {
          id: "r1",
          configurationId: "c1",
          result: {
            status: "unhealthy",
            metadata: {
              collectors: {
                a: storedItem("ra", {}),
                b: storedItem("rb", {}),
              },
            },
          },
        },
      ],
      checksById: checks([patternEntry("a", "pat-1"), patternEntry("b", "pat-2")]),
      strategyRegistry: noStrategies,
      collectorRegistry: patternRegistry,
    });
    expect(run?.explanation.items.map((item) => item.label)).toEqual([
      "“Player <*> joined the game” pattern",
      "“Player <*> was kicked” pattern",
    ]);
    expect(run?.explanation.headline).toStartWith("“Player <*> joined the game” pattern: ");
  });
});
