import { z } from "zod";
import {
  field,
  defineCollectorResult,
  extractErrorMessage,
  Versioned,
  configString,
  configNumber,
} from "@checkstack/common";
import {
  MAX_IDENTIFIER_CHARS,
  MAX_VALUE_CHARS,
  MAX_KEY_CHARS,
  MAX_LIST_ENTRIES,
} from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultArray,
  healthResultJSONPath,
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import { ldapTransportPlugin, type LdapTransportClient } from "./transport-client";

const searchConfigSchema = z.object({
  base: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe("Base DN to search from, e.g. ou=people,dc=example,dc=com")
    .meta({ title: "Base DN" }),
  filter: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .default("(objectClass=*)")
    .describe("LDAP search filter, e.g. (uid=alice)"),
  scope: field
    .enum(["sub", "one", "base"], {
      label: "Scope",
      description: "How deep to search below the base DN",
      labels: {
        sub: { label: "Whole subtree", description: "The base and everything below it" },
        one: { label: "One level", description: "Direct children of the base" },
        base: { label: "Base only", description: "Only the base entry itself" },
      },
    })
    .default("sub"),
  attributes: z
    .array(configString({}).max(MAX_KEY_CHARS).describe("Attribute name"))
    .max(MAX_LIST_ENTRIES)
    .default([])
    .describe("Attributes to read from each entry (empty returns all)"),
  sizeLimit: configNumber({})
    .int()
    .min(1)
    .max(100_000)
    .default(1000)
    .describe("Most entries the server may return")
    .meta({ title: "Size limit" }),
  reportEntries: configNumber({})
    .int()
    .min(0)
    .max(50)
    .default(5)
    .describe("How many entries to include in the result (as JSON and values)")
    .meta({ title: "Entries to report" }),
});
export type SearchConfig = z.infer<typeof searchConfigSchema>;

const searchResultSchema = healthResultSchema({
  searchOk: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Search succeeded",
    "x-chart-true-label": "ok",
    "x-chart-false-label": "refused",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  resultCode: healthResultNumber({ "x-chart-label": "Search result code" }),
  message: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Server message",
    "x-anomaly-enabled": false,
  }).optional(),
  resultCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Entries found",
    "x-chart-priority": 12,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }),
  sizeLimitExceeded: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Size limit reached",
    "x-anomaly-enabled": false,
  }),
  entries: healthResultJSONPath({
    "x-chart-label": "Entries (JSON)",
  }).optional(),
  values: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Attribute values",
    "x-anomaly-enabled": false,
  }).optional(),
  searchTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Search time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

const searchAggregatedFields = {
  avgSearchTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg search time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  avgResultCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg entries found",
    "x-anomaly-enabled": false,
    "x-chart-priority": 15,
  }),
  okRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Search success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type SearchAggregatedResult = InferAggregatedResult<typeof searchAggregatedFields>;

export const searchResultContract = defineCollectorResult({
  schema: searchResultSchema,
  assertable: {
    searchOk: { label: "Search succeeded", symptom: "could not complete the search", kind: "boolean" },
    resultCode: { label: "Search result code", symptom: "returned an unexpected result code", kind: "number" },
    message: { label: "Server message", symptom: "got an unexpected answer", kind: "string" },
    resultCount: { label: "Entries found", symptom: "returned an unexpected number of entries", kind: "number" },
    sizeLimitExceeded: { label: "Size limit reached", symptom: "hit the size limit", kind: "boolean" },
    entries: { label: "Entries (JSON)", symptom: "returned unexpected entries", kind: "json" },
    values: { label: "Attribute values", symptom: "returned unexpected values", kind: "list" },
    searchTimeMs: { label: "Search time", symptom: "searched too slowly", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "searchOk", operator: "isTrue" }],
});

/**
 * Runs a search and reports how many entries came back and their selected
 * attributes. Zero results is a successful search (assert on the count); a
 * refusal such as 32 (no such object) or 50 (insufficient access) is the
 * server's answer and a metric. Only a dropped connection or timeout fails.
 */
export class SearchCollector implements CollectorStrategy<
  LdapTransportClient,
  SearchConfig,
  SearchResult,
  typeof searchAggregatedFields
> {
  id = "search";
  label = "LDAP search";
  instanceNoun = { singular: "search", plural: "searches" };
  description = "Search the directory and check the entries that come back";
  supportedPlugins = [ldapTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: SearchConfig | undefined;
    result: SearchResult | undefined;
  }): string | undefined {
    return config?.filter;
  }

  config = new Versioned({ version: 1, schema: searchConfigSchema });
  result = new Versioned({ version: 1, schema: searchResultSchema });
  resultContract = searchResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: searchAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: SearchConfig;
    client: LdapTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SearchResult>> {
    const started = performance.now();
    try {
      const response = await client.exec({
        action: "search",
        search: {
          base: config.base,
          filter: config.filter,
          scope: config.scope,
          attributes: config.attributes,
          sizeLimit: config.sizeLimit,
          reportEntries: config.reportEntries,
        },
      });
      if (response.action !== "search") throw new Error("Unexpected transport response");
      const { search } = response;
      return {
        result: {
          searchOk: search.resultCode === 0,
          resultCode: search.resultCode,
          ...(search.message === undefined ? {} : { message: search.message }),
          resultCount: search.resultCount,
          sizeLimitExceeded: search.sizeLimitExceeded,
          entries: search.entriesJson,
          values: search.values,
          searchTimeMs: search.searchMs,
        },
      };
    } catch (error) {
      return {
        result: {
          searchOk: false,
          resultCode: -1,
          resultCount: 0,
          sizeLimitExceeded: false,
          searchTimeMs: Math.round(performance.now() - started),
        },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SearchAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SearchResult>;
  }): SearchAggregatedResult {
    const metadata = run.metadata;
    return {
      avgSearchTimeMs: mergeAverage({
        existing: existing?.avgSearchTimeMs,
        value: metadata?.searchTimeMs,
      }),
      avgResultCount: mergeAverage({
        existing: existing?.avgResultCount,
        value: metadata?.resultCount,
      }),
      okRate: mergeRate({ existing: existing?.okRate, success: metadata?.searchOk }),
    };
  }
}
