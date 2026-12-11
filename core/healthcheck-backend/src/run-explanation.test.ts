import { describe, expect, it } from "bun:test";
import {
  Versioned,
  urlForInstanceName,
  z,
  type CollectorRegistry,
  type RegisteredCollector,
} from "@checkstack/backend-api";
import { defineCollectorResult } from "@checkstack/common";
import {
  describeCollectorInstance,
  envelopeCollectorsFor,
  MAX_INSTANCE_LABEL_CHARS,
  withRunExplanations,
} from "./run-explanation";

const configSchema = z.object({ url: z.string(), method: z.enum(["GET", "POST"]) });
const resultSchema = z.object({ statusCode: z.number() });

/** A minimal HTTP-like collector (the real one lives in a plugin). */
const http = {
  id: "request",
  label: "HTTP request",
  allowMultiple: true,
  config: new Versioned({ version: 1, schema: configSchema }),
  result: new Versioned({ version: 1, schema: resultSchema }),
  resultContract: defineCollectorResult({
    schema: resultSchema,
    assertable: { statusCode: { label: "Status code", kind: "number" } },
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
      collectorsByConfiguration: new Map([["c1", [entry("a", "https://x.test/ok"), entry("b", "https://x.test/health")]]]),
      collectorRegistry: registry,
    });
    expect(run?.explanation.headline).toBe("GET https://x.test/health: status code 404, expected 200");
    expect(run?.explanation.items.map((item) => item.label)).toEqual([
      "GET https://x.test/ok",
      "GET https://x.test/health",
    ]);
  });
});
