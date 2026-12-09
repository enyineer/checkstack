import { describe, expect, it } from "bun:test";
import type { DashboardSnapshotReadArgs } from "@checkstack/dashboards-backend";
import type { TracesQuery } from "@checkstack/tracestream-common";
import { tracesSnapshotReader } from "./dashboard-snapshot-readers";

const RAW_TRACE_ID = "TRACE-ID-0123456789abcdef";
const RAW_ATTRIBUTE = "SPAN-ATTR-SECRET-77";

function query(overrides: Partial<TracesQuery>): TracesQuery {
  return {
    streamId: "stream-1",
    mode: "throughput",
    serviceName: "",
    spanName: "",
    onlyErrors: false,
    limit: 50,
    ...overrides,
  };
}

function args({
  query: q,
  allowed,
  calls,
}: {
  query: TracesQuery;
  allowed: string[];
  calls: Array<{ name: string; input: unknown }>;
}): DashboardSnapshotReadArgs<TracesQuery> {
  const t = new Date("2026-01-01T00:00:00Z");
  const client = {
    getOpBuckets: async (input: unknown) => {
      calls.push({ name: "getOpBuckets", input });
      return {
        grain: "minute",
        buckets: [
          {
            bucketStart: t,
            spanCount: 120,
            errorCount: 6,
            durSumMs: 12_000,
            durMinMs: 1,
            durMaxMs: 900,
            p95Ms: 400,
          },
        ],
      };
    },
    searchTraces: async (input: unknown) => {
      calls.push({ name: "searchTraces", input });
      const trace = (n: number, hasError: boolean, durationMs: number) => ({
        traceId: `${RAW_TRACE_ID}-${n}`,
        rootServiceName: "checkout",
        rootSpanName: "POST /pay",
        startTs: t,
        durationMs,
        spanCount: 5,
        errorSpanCount: hasError ? 1 : 0,
        hasError,
        retained: true,
        lastSpanAt: t,
        attributes: { secret: RAW_ATTRIBUTE },
      });
      return {
        traces: [trace(1, true, 300), trace(2, false, 100), trace(3, false, 200)],
        nextCursor: null,
      };
    },
    // Span-level endpoints. The reader must never call them.
    getTrace: async () => {
      calls.push({ name: "getTrace", input: undefined });
      return { summary: {}, spans: [{ attributes: { secret: RAW_ATTRIBUTE } }] };
    },
  };
  return {
    query: q,
    systemId: "sys",
    timeRange: { from: t, to: new Date("2026-01-01T06:00:00Z") },
    maxDataPoints: 300,
    readIssues: async () => [],
    gate: async ({ ids }) => ids.filter((id) => allowed.includes(id)),
    readIssues: async () => [],
    rpcClient: {
      forPlugin: () => client,
    } as unknown as DashboardSnapshotReadArgs<TracesQuery>["rpcClient"],
  };
}

describe("tracesSnapshotReader", () => {
  it("is restricted, and reads nothing, when the creator cannot read the stream", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const result = await tracesSnapshotReader.read(
      args({ query: query({}), allowed: ["stream-2"], calls }),
    );
    expect(result).toEqual({ status: "restricted" });
    expect(calls).toEqual([]);
  });

  it("returns no frames for an incomplete query without gating or reading", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const result = await tracesSnapshotReader.read(
      args({ query: query({ streamId: "" }), allowed: [], calls }),
    );
    expect(result).toEqual({ status: "ok", frames: [] });
    expect(calls).toEqual([]);
  });

  it("serves an aggregate mode as the signed-in panel draws it, with the selection", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const result = await tracesSnapshotReader.read(
      args({
        query: query({
          mode: "errorRate",
          serviceName: "checkout",
          spanName: "POST /pay",
        }),
        allowed: ["stream-1"],
        calls,
      }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.summary).toBeUndefined();
    const [frame] = result.frames;
    if (frame?.kind !== "timeseries") throw new Error("expected a time series");
    expect(frame.series[0]?.points[0]?.v).toBeCloseTo(5);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toMatchObject({
      serviceName: "checkout",
      spanName: "POST /pay",
    });
  });

  it("serves the TRACE LIST as a labelled summary with no trace id or attribute", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const result = await tracesSnapshotReader.read(
      args({
        query: query({ mode: "traces", onlyErrors: true }),
        allowed: ["stream-1"],
        calls,
      }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.summary).toContain("Summary");
    const [frame] = result.frames;
    if (frame?.kind !== "table") throw new Error("expected a table");
    expect(frame.rows).toEqual([
      {
        service: "checkout",
        operation: "POST /pay",
        traces: 3,
        errors: 1,
        avgDuration: 200,
        maxDuration: 300,
        status: "unhealthy",
      },
    ]);
    expect(calls.map((c) => c.name)).toEqual(["searchTraces"]);
    expect(calls[0]?.input).toMatchObject({ status: "error" });
    const json = JSON.stringify(result);
    expect(json).not.toContain(RAW_TRACE_ID);
    expect(json).not.toContain(RAW_ATTRIBUTE);
    expect(frame.columns.map((c) => c.key)).not.toContain("traceId");
  });
});
