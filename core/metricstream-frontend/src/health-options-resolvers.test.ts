import { describe, it, expect } from "bun:test";
import {
  streamToOption,
  metricNameToOption,
  stringToOption,
  readSelectedStreamId,
  readCollectorMetricName,
  readRowLabelKey,
  readDenominatorMetricName,
  buildMetricstreamOptionsResolvers,
} from "./health-options-resolvers";
import type { ConfigOptionsResolverContext } from "@checkstack/healthcheck-frontend";

describe("option mappers", () => {
  it("maps a stream to value=id, label=name", () => {
    expect(streamToOption({ id: "s1", name: "Prod" })).toEqual({
      value: "s1",
      label: "Prod",
    });
  });

  it("labels a metric name with type, unit and series count", () => {
    const opt = metricNameToOption({
      name: "http_requests_total",
      type: "counter",
      counterKind: "cumulative",
      unit: "1",
      help: null,
      seriesCount: 12,
      lastSeenAt: new Date(),
    });
    expect(opt.value).toBe("http_requests_total");
    expect(opt.label).toBe("http_requests_total (counter 1, 12 series)");
  });

  it("maps a raw string to a value=label option", () => {
    expect(stringToOption("GET")).toEqual({ value: "GET", label: "GET" });
  });
});

describe("form-value readers", () => {
  it("reads the strategy stream id", () => {
    expect(readSelectedStreamId({ streamId: "s1" })).toBe("s1");
    expect(readSelectedStreamId({})).toBeUndefined();
    expect(readSelectedStreamId({ streamId: "" })).toBeUndefined();
  });

  it("reads the collector metric name", () => {
    expect(readCollectorMetricName({ metricName: "m" })).toBe("m");
    expect(readCollectorMetricName({})).toBeUndefined();
  });

  it("reads the filter ROW's own key (row-scoped formValues)", () => {
    // The DynamicForm row-scoping merges the row's fields over the whole-form
    // values, so the label-value resolver sees both `metricName` and its row's
    // `key` in one `formValues` object.
    const rowScoped = { metricName: "m", key: "method", value: "" };
    expect(readCollectorMetricName(rowScoped)).toBe("m");
    expect(readRowLabelKey(rowScoped)).toBe("method");
    expect(readRowLabelKey({ metricName: "m" })).toBeUndefined();
  });
});

describe("denominator (ratio) pickers", () => {
  it("reads the denominator metric name, not the numerator's", () => {
    const rowScoped = {
      metricName: "errors_total",
      denominatorMetricName: "requests_total",
      key: "code",
    };
    expect(readDenominatorMetricName(rowScoped)).toBe("requests_total");
    expect(readDenominatorMetricName({ metricName: "m" })).toBeUndefined();
    expect(readDenominatorMetricName({ denominatorMetricName: "" })).toBeUndefined();
  });

  it("lists the DENOMINATOR metric's label keys and values", async () => {
    const calls: Array<{ method: string; input: Record<string, unknown> }> = [];
    const client = {
      listLabelKeys: async (input: Record<string, unknown>) => {
        calls.push({ method: "listLabelKeys", input });
        return { keys: ["code"] };
      },
      listLabelValues: async (input: Record<string, unknown>) => {
        calls.push({ method: "listLabelValues", input });
        return { values: ["200", "502"] };
      },
    };
    const context = {
      rpcApi: { forPlugin: () => client },
      strategyConfig: { streamId: "s1" },
    } as unknown as ConfigOptionsResolverContext;
    const resolvers = buildMetricstreamOptionsResolvers(context);
    const formValues = {
      metricName: "errors_total",
      denominatorMetricName: "requests_total",
      key: "code",
    };

    expect(
      await resolvers.metricstreamDenominatorLabelKey(formValues),
    ).toEqual([{ value: "code", label: "code" }]);
    expect(
      await resolvers.metricstreamDenominatorLabelValue(formValues),
    ).toEqual([
      { value: "200", label: "200" },
      { value: "502", label: "502" },
    ]);
    expect(calls.map((call) => call.input.metricName)).toEqual([
      "requests_total",
      "requests_total",
    ]);
    // The numerator pickers keep reading `metricName`.
    await resolvers.metricstreamLabelKey(formValues);
    expect(calls.at(-1)?.input.metricName).toBe("errors_total");
  });
});
