import { describe, expect, it } from "bun:test";
import type { DashboardSnapshotReadArgs } from "@checkstack/dashboards-backend";
import type { LogsQuery } from "@checkstack/logstream-common";
import { logsSnapshotReader } from "./dashboard-snapshot-readers";

const RAW_LINE = "RAW-LINE user alice@example.com password=hunter2 failed";
const RAW_ATTRIBUTE = "ATTR-SECRET-9f3a";
const RAW_TRACE_ID = "TRACE-ID-0123456789abcdef";
const RAW_TEMPLATE = "PATTERN-TEXT connect to <*> refused";
const PATTERN_ID = "pattern-uuid-aaaa-bbbb";

function query(overrides: Partial<LogsQuery>): LogsQuery {
  return {
    streamId: "stream-1",
    mode: "volume",
    text: "",
    severityBands: [],
    limit: 100,
    ...overrides,
  };
}

function args({
  query: q,
  allowed,
  calls,
}: {
  query: LogsQuery;
  allowed: string[];
  calls: string[];
}): DashboardSnapshotReadArgs<LogsQuery> {
  const t = new Date("2026-01-01T00:00:00Z");
  const client = {
    getSeverityBuckets: async () => {
      calls.push("getSeverityBuckets");
      return {
        grain: "minute",
        points: [
          { bucketStart: t, band: "error", count: 4 },
          { bucketStart: t, band: "info", count: 90 },
        ],
      };
    },
    getPatternBuckets: async () => {
      calls.push("getPatternBuckets");
      return {
        grain: "minute",
        points: [
          { bucketStart: t, patternId: PATTERN_ID, count: 7 },
          { bucketStart: t, patternId: "pattern-other", count: 2 },
        ],
      };
    },
    // Raw-content endpoints. The reader must never call them.
    searchEvents: async () => {
      calls.push("searchEvents");
      return {
        events: [
          {
            id: "e1",
            ts: t,
            band: "error",
            body: RAW_LINE,
            attributes: { token: RAW_ATTRIBUTE },
            traceId: RAW_TRACE_ID,
          },
        ],
      };
    },
    listPatterns: async () => {
      calls.push("listPatterns");
      return [{ id: PATTERN_ID, template: RAW_TEMPLATE, band: "error" }];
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
    } as unknown as DashboardSnapshotReadArgs<LogsQuery>["rpcClient"],
  };
}

function expectNoRawContent(result: unknown): void {
  const json = JSON.stringify(result);
  for (const secret of [
    RAW_LINE,
    "hunter2",
    "alice@example.com",
    RAW_ATTRIBUTE,
    RAW_TRACE_ID,
    RAW_TEMPLATE,
    PATTERN_ID,
  ]) {
    expect(json).not.toContain(secret);
  }
}

describe("logsSnapshotReader", () => {
  it("is restricted, and reads nothing, when the creator cannot read the stream", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({ query: query({}), allowed: [], calls }),
    );
    expect(result).toEqual({ status: "restricted" });
    expect(calls).toEqual([]);
  });

  it("is restricted for a team-scoped creator holding a grant on ANOTHER stream", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({ query: query({}), allowed: ["stream-2"], calls }),
    );
    expect(result).toEqual({ status: "restricted" });
    expect(calls).toEqual([]);
  });

  it("returns no frames for an incomplete query without gating or reading", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({ query: query({ streamId: "" }), allowed: [], calls }),
    );
    expect(result).toEqual({ status: "ok", frames: [] });
    expect(calls).toEqual([]);
  });

  it("serves the severity volume as is for the volume mode", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({ query: query({ mode: "volume" }), allowed: ["stream-1"], calls }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.summary).toBeUndefined();
    const [frame] = result.frames;
    expect(frame?.kind).toBe("timeseries");
    if (frame?.kind !== "timeseries") return;
    expect(frame.series.map((s) => s.name)).toEqual(["Info", "Error"]);
    expect(calls).toEqual(["getSeverityBuckets"]);
  });

  it("serves the log LINES mode as a labelled severity summary, never the lines", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({
        query: query({ mode: "events", text: "failed" }),
        allowed: ["stream-1"],
        calls,
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.summary).toContain("Summary");
    expect(result.frames.every((f) => f.kind === "timeseries")).toBe(true);
    expect(calls).not.toContain("searchEvents");
    expectNoRawContent(result);
  });

  it("serves the pattern mode as ranked, anonymous series without pattern text or ids", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({
        query: query({ mode: "patterns" }),
        allowed: ["stream-1"],
        calls,
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const [frame] = result.frames;
    if (frame?.kind !== "timeseries") throw new Error("expected a time series");
    expect(frame.series.map((s) => s.name)).toEqual(["Pattern 1", "Pattern 2"]);
    expect(frame.series[0]?.points[0]?.v).toBe(7);
    expect(calls).toEqual(["getPatternBuckets"]);
    expect(calls).not.toContain("listPatterns");
    expectNoRawContent(result);
  });

  it("honours the severity filter of the query", async () => {
    const calls: string[] = [];
    const result = await logsSnapshotReader.read(
      args({
        query: query({ mode: "events", severityBands: ["error"] }),
        allowed: ["stream-1"],
        calls,
      }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    const [frame] = result.frames;
    if (frame?.kind !== "timeseries") throw new Error("expected a time series");
    expect(frame.series.map((s) => s.name)).toEqual(["Error"]);
  });
});
