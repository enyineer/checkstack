import { describe, expect, it } from "bun:test";
import type { DashboardSnapshotReadArgs } from "@checkstack/dashboards-backend-api";
import type { MetricQuery } from "@checkstack/metricstream-common";
import { metricSnapshotReader } from "./dashboard-snapshot-readers";

const query = {
  streamId: "stream-1",
  metricName: "cpu",
  aggregation: "avg",
  labelFilters: [],
} as unknown as MetricQuery;

function args({
  allowed,
  calls,
}: {
  allowed: string[];
  calls: string[];
}): DashboardSnapshotReadArgs<MetricQuery> {
  const client = {
    listMetricNames: async () => {
      calls.push("listMetricNames");
      return { names: [{ name: "cpu", type: "gauge", counterKind: null, unit: null }] };
    },
    listLabelValues: async () => {
      calls.push("listLabelValues");
      return { values: [] };
    },
    getMetricBuckets: async () => {
      calls.push("getMetricBuckets");
      return { grain: "minute", points: [] };
    },
  };
  return {
    query,
    systemId: "sys",
    timeRange: {
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2026-01-01T06:00:00Z"),
    },
    maxDataPoints: 300,
    readIssues: async () => [],
    gate: async ({ ids }) => ids.filter((id) => allowed.includes(id)),
    rpcClient: {
      forPlugin: () => client,
    } as unknown as DashboardSnapshotReadArgs<MetricQuery>["rpcClient"],
  };
}

describe("metricSnapshotReader", () => {
  it("is restricted, and reads nothing, when the creator cannot read the stream", async () => {
    const calls: string[] = [];
    const result = await metricSnapshotReader.read(args({ allowed: [], calls }));
    expect(result).toEqual({ status: "restricted" });
    expect(calls).toEqual([]);
  });

  it("reads the stream the creator may read", async () => {
    const calls: string[] = [];
    const result = await metricSnapshotReader.read(
      args({ allowed: ["stream-1"], calls }),
    );
    expect(result.status).toBe("ok");
    expect(calls).toContain("getMetricBuckets");
  });

  it("returns no frames for an incomplete query without gating or reading", async () => {
    const calls: string[] = [];
    const incomplete = args({ allowed: [], calls });
    const result = await metricSnapshotReader.read({
      ...incomplete,
      query: { ...query, streamId: "" },
    });
    expect(result).toEqual({ status: "ok", frames: [] });
    expect(calls).toEqual([]);
  });
});
