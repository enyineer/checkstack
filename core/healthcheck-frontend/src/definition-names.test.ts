import { describe, expect, it } from "bun:test";
import type { DisplayNameNamespace } from "@checkstack/frontend-api";
import { healthcheckDisplayNames, parseResultFieldId, resultFieldId } from "./definition-names";

const names = {
  collectors: {
    "metricstream.metric-window": {
      displayName: "Metric window",
      fields: { secondsSinceLastSample: "Time since last sample" },
    },
  },
  strategies: { "healthcheck-http.http": "HTTP" },
};

/** A fake client answering `getDefinitionNames` and recording the requests. */
function fakeClient() {
  const calls: unknown[] = [];
  const client = (() => ({
    getDefinitionNames: {
      call: async (input: unknown) => {
        calls.push(input);
        return names;
      },
    },
  })) as never;
  return { client, calls };
}

function namespace(id: string): DisplayNameNamespace {
  return healthcheckDisplayNames.find((entry) => entry.namespace === id)!;
}

describe("healthcheck display-name namespaces", () => {
  it("registers collector, healthCheckStrategy and resultField with a noun each", () => {
    expect(healthcheckDisplayNames.map((entry) => [entry.namespace, entry.noun])).toEqual([
      ["collector", "check item"],
      ["healthCheckStrategy", "check type"],
      ["resultField", "result field"],
    ]);
  });

  it("names collectors from one deduplicated lookup", async () => {
    const { client, calls } = fakeClient();
    const answer = await namespace("collector").resolve({
      ids: ["metricstream.metric-window", "gone.gone"],
      client,
    });
    expect(answer).toEqual({ "metricstream.metric-window": "Metric window" });
    expect(calls).toEqual([{ collectorIds: ["metricstream.metric-window", "gone.gone"] }]);
  });

  it("names strategies", async () => {
    const { client } = fakeClient();
    expect(
      await namespace("healthCheckStrategy").resolve({ ids: ["healthcheck-http.http"], client }),
    ).toEqual({ "healthcheck-http.http": "HTTP" });
  });

  it("names result fields by collector and field, skipping unknown ones and malformed ids", async () => {
    const { client } = fakeClient();
    const known = resultFieldId({ collectorId: "metricstream.metric-window", field: "secondsSinceLastSample" });
    const answer = await namespace("resultField").resolve({
      ids: [known, resultFieldId({ collectorId: "metricstream.metric-window", field: "nope" }), "not-an-id"],
      client,
    });
    expect(answer).toEqual({ [known]: "Time since last sample" });
  });

  it("round-trips a result field id", () => {
    const id = resultFieldId({ collectorId: "a.b", field: "c" });
    expect(parseResultFieldId({ id })).toEqual({ collectorId: "a.b", field: "c" });
    expect(parseResultFieldId({ id: "plain" })).toBeUndefined();
  });
});
