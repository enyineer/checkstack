import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  createMockSignalService,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  DEFAULT_TRACE_STREAM_CONFIG,
  type TraceStreamConfig,
} from "@checkstack/tracestream-common";
import type { NormalizedSpan } from "@checkstack/telemetry-common";
import * as schema from "../schema";
import {
  createStorage,
  type Storage,
  type InsertSpanInput,
  type SummaryFlushInput,
} from "../storage";
import { createImportantEventRecorder } from "../events/recorder";
import { createIngestPipeline } from "./pipeline";

/** Poll until `cond` holds (for fire-and-forget writes) or time out. */
async function waitFor(
  cond: () => Promise<boolean>,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  for (;;) {
    if (await cond()) return;
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

/** The streams the tests send to: a flush writes nothing for one that is gone. */
const STREAM_IDS = [
  "flush-stream",
  "atomic-stream",
  "retry-stream",
  "idem-flush-stream",
  "bytecap-stream",
  "bad-text-stream",
  "one-refused-stream",
  "cap-over-flushes",
  "cap-late-failures",
  "cap-buckets",
];

const TRACE_ID = "5b8aa5a2d2c872e8321cf37308d69df2";

function span(over: Partial<NormalizedSpan> & { spanId: string }): NormalizedSpan {
  const startTs = over.startTs ?? new Date();
  return {
    traceId: TRACE_ID,
    name: "op",
    kind: "server",
    startTs,
    endTs: over.endTs ?? new Date(startTs.getTime() + 25),
    resource: { serviceName: "checkout" },
    ...over,
  };
}

describe.skipIf(!isIntegrationEnabled())("tracestream ingest flush (integration)", () => {
  let test: TestDb<typeof schema>;
  let storage: Storage;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
    storage = createStorage({ db: test.db });
    await test.db.insert(schema.traceStreams).values(
      STREAM_IDS.map((id) => ({
        id,
        name: id,
        config: DEFAULT_TRACE_STREAM_CONFIG,
      })),
    );
  });
  afterAll(async () => {
    await test.dispose();
  });

  function pipelineFor() {
    const recorder = createImportantEventRecorder({
      store: storage.importantEvents,
      signalService: createMockSignalService(),
      logger: createMockLogger(),
    });
    return createIngestPipeline({
      storage,
      recorder,
      signalService: createMockSignalService(),
      logger: createMockLogger(),
      flushIntervalMs: 100_000,
    });
  }

  it("folds a flush into spans, summary, op buckets and the catalog", async () => {
    const streamId = "flush-stream";
    const config: TraceStreamConfig = DEFAULT_TRACE_STREAM_CONFIG;
    const now = new Date("2026-07-14T10:00:00.000Z");
    const pipeline = pipelineFor();

    pipeline.ingest({
      streamId,
      config,
      now,
      spans: [
        span({ spanId: "aaaaaaaaaaaaaaa1", parentSpanId: undefined, name: "POST /checkout", startTs: now, endTs: new Date(now.getTime() + 120) }),
        span({ spanId: "aaaaaaaaaaaaaaa2", parentSpanId: "aaaaaaaaaaaaaaa1", startTs: new Date(now.getTime() + 10), endTs: new Date(now.getTime() + 40), status: { code: "error" } }),
      ],
    });
    await pipeline.flushNow();
    pipeline.stop();

    const spans = await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 });
    expect(spans).toHaveLength(2);

    const summary = await storage.summaries.getSummary({ streamId, traceId: TRACE_ID });
    expect(summary?.spanCount).toBe(2);
    expect(summary?.errorSpanCount).toBe(1);
    expect(summary?.hasError).toBe(true);
    expect(summary?.rootSpanName).toBe("POST /checkout");

    const services = await storage.serviceOps.listServices({ streamId });
    expect(services.map((s) => s.serviceName)).toContain("checkout");

    const topServices = await storage.opBuckets.topServices({
      streamId,
      since: new Date(now.getTime() - 60_000),
      limit: 10,
    });
    expect(topServices.find((s) => s.serviceName === "checkout")?.spanCount).toBe(2);

    const activity = await storage.activity.read({ streamId });
    expect(activity?.lastReceivedAt).not.toBeNull();
  });

  it("rolls the whole flush back on a mid-transaction failure (no partial rows)", async () => {
    const streamId = "atomic-stream";
    const traceId = "1111111111111111111111111111aaaa";
    const now = new Date("2026-07-14T11:00:00.000Z");
    const insert: InsertSpanInput = {
      streamId,
      traceId,
      spanId: "aaaaaaaaaaaaaaa1",
      parentSpanId: null,
      name: "op",
      kind: "server",
      serviceName: "svc",
      startTs: now,
      durationMs: 10,
      statusCode: "ok",
      statusMessage: null,
      attributes: null,
      events: null,
      links: null,
      resourceAttributes: null,
    };
    const summary: SummaryFlushInput = {
      streamId,
      traceId,
      startTs: now,
      lastSpanAt: new Date(now.getTime() + 10),
      spanCount: 1,
      errorSpanCount: 0,
      hasError: false,
      rootServiceName: "svc",
      rootSpanName: "op",
      receivedAt: now,
      operations: [{ serviceName: "checkout", spanName: "op" }],
    };
    await expect(
      storage.withFlushTransaction(async (ports) => {
        await ports.spans.insertSpans({ spans: [insert] });
        await ports.summaries.upsertFromFlush({ summaries: [summary] });
        // Fail AFTER two partial writes; the transaction must roll both back.
        throw new Error("boom mid-flush");
      }),
    ).rejects.toThrow("boom mid-flush");

    expect(await storage.spans.listSpansForTrace({ streamId, traceId, limit: 100 })).toHaveLength(0);
    expect(await storage.summaries.getSummary({ streamId, traceId })).toBeNull();
  });

  it("retries a failed flush once and commits exactly once (no double-fold)", async () => {
    const streamId = "retry-stream";
    const now = new Date("2026-07-14T11:30:00.000Z");
    let calls = 0;
    // Flaky storage: the FIRST transaction attempt fails (rolls back), the
    // second runs for real. A retry after an atomic rollback cannot double-fold.
    const flaky: Storage = {
      ...storage,
      withFlushTransaction: async (fn) => {
        calls += 1;
        if (calls === 1) throw new Error("transient");
        return storage.withFlushTransaction(fn);
      },
    };
    const pipeline = createIngestPipeline({
      storage: flaky,
      recorder: createImportantEventRecorder({
        store: storage.importantEvents,
        signalService: createMockSignalService(),
        logger: createMockLogger(),
      }),
      signalService: createMockSignalService(),
      logger: createMockLogger(),
      flushIntervalMs: 100_000,
    });
    pipeline.ingest({
      streamId,
      config: DEFAULT_TRACE_STREAM_CONFIG,
      now,
      spans: [
        span({ spanId: "bbbbbbbbbbbbbbb1", parentSpanId: undefined, startTs: now, endTs: new Date(now.getTime() + 20) }),
      ],
    });
    await pipeline.flushNow();
    pipeline.stop();

    expect(calls).toBe(2);
    const summary = await storage.summaries.getSummary({ streamId, traceId: TRACE_ID });
    expect(summary?.spanCount).toBe(1); // committed once, not doubled
    expect(await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 })).toHaveLength(1);
  });

  it("re-flushing the same spans folds aggregates only over the newly-inserted subset", async () => {
    const streamId = "idem-flush-stream";
    const now = new Date("2026-07-14T11:45:00.000Z");
    const config: TraceStreamConfig = DEFAULT_TRACE_STREAM_CONFIG;
    const spans = [
      span({ spanId: "ddddddddddddddd1", parentSpanId: undefined, name: "GET /", startTs: now, endTs: new Date(now.getTime() + 30) }),
      span({ spanId: "ddddddddddddddd2", parentSpanId: "ddddddddddddddd1", startTs: new Date(now.getTime() + 5), endTs: new Date(now.getTime() + 20) }),
    ];

    // First delivery.
    const p1 = pipelineFor();
    p1.ingest({ streamId, config, now, spans });
    await p1.flushNow();
    p1.stop();

    // At-least-once re-delivery of the SAME spans (plus one genuinely new span).
    const p2 = pipelineFor();
    p2.ingest({
      streamId,
      config,
      now,
      spans: [
        ...spans,
        span({ spanId: "ddddddddddddddd3", parentSpanId: "ddddddddddddddd1", startTs: new Date(now.getTime() + 8), endTs: new Date(now.getTime() + 18) }),
      ],
    });
    await p2.flushNow();
    p2.stop();

    // Exactly three spans stored (no duplicate rows).
    const stored = await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 });
    expect(stored.map((s) => s.spanId).toSorted()).toEqual([
      "ddddddddddddddd1",
      "ddddddddddddddd2",
      "ddddddddddddddd3",
    ]);

    // The summary counts each span once: 2 from the first flush + 1 new = 3,
    // NOT 2 + 3 (which is what re-folding the duplicates would produce).
    const summary = await storage.summaries.getSummary({ streamId, traceId: TRACE_ID });
    expect(summary?.spanCount).toBe(3);

    // The op buckets likewise reflect three spans total, not five.
    const bucketStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const buckets = await storage.opBuckets.queryBuckets({
      streamId,
      serviceName: "checkout",
      from: bucketStart,
      to: new Date(bucketStart.getTime() + 60_000),
      grain: "minute",
    });
    const total = buckets.reduce((n, b) => n + b.spanCount, 0);
    expect(total).toBe(3);
  });

  it("records span_bytes_exceeded and drops payloads over maxSpanBytes", async () => {
    const streamId = "bytecap-stream";
    const now = new Date("2026-07-14T12:00:00.000Z");
    const config: TraceStreamConfig = { ...DEFAULT_TRACE_STREAM_CONFIG, maxSpanBytes: 256 };
    const pipeline = pipelineFor();
    pipeline.ingest({
      streamId,
      config,
      now,
      spans: [
        span({
          spanId: "ccccccccccccccc1",
          parentSpanId: undefined,
          startTs: now,
          endTs: new Date(now.getTime() + 15),
          attributes: { big: "x".repeat(2000) },
        }),
      ],
    });
    await pipeline.flushNow();
    pipeline.stop();

    // The span is stored but its oversized payload was dropped.
    const spans = await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 });
    expect(spans).toHaveLength(1);
    expect(spans[0].attributes).toBeNull();
    // The event is recorded fire-and-forget from ingest; poll for it.
    await waitFor(async () =>
      (await storage.importantEvents.list({ streamId, limit: 10 })).events.some(
        (e) => e.type === "span_bytes_exceeded",
      ),
    );
  });

  /** Ingest and flush one delivery through a pipeline of its own. */
  async function deliver({
    streamId,
    spans,
    now,
    config = DEFAULT_TRACE_STREAM_CONFIG,
  }: {
    streamId: string;
    spans: NormalizedSpan[];
    now: Date;
    config?: TraceStreamConfig;
  }) {
    const pipeline = pipelineFor();
    pipeline.ingest({ streamId, config, now, spans });
    await pipeline.flushNow();
    pipeline.stop();
  }

  it("stores a span with text the database refuses and its neighbors", async () => {
    const streamId = "bad-text-stream";
    const now = new Date();
    await deliver({
      streamId,
      now,
      spans: [
        span({ spanId: "eeeeeeeeeeeeeee1" }),
        span({
          spanId: "eeeeeeeeeeeeeee2",
          name: "a\u0000b",
          attributes: { "k\u0000": "v\u0000", cut: "\uD83D" },
          status: { code: "error", message: "bad\u0000" },
        }),
        span({
          spanId: "eeeeeeeeeeeeeee3",
          name: Array.from({ length: 6000 }, (_, i) => String.fromCodePoint(0x4e_00 + ((i * 7919) % 20_000))).join(""),
          resource: { serviceName: "s".repeat(5000) },
        }),
      ],
    });
    const stored = await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 });
    expect(stored.map((s) => s.spanId).toSorted()).toEqual([
      "eeeeeeeeeeeeeee1",
      "eeeeeeeeeeeeeee2",
      "eeeeeeeeeeeeeee3",
    ]);
  });

  it("drops only the span the database refuses, and counts it", async () => {
    const streamId = "one-refused-stream";
    const now = new Date();
    await deliver({
      streamId,
      now,
      spans: [
        ...Array.from({ length: 9 }, (_, i) => span({ spanId: `fffffffffffffff${i}` })),
        // An id longer than an index entry can be.
        span({
          spanId: Array.from({ length: 9000 }, (_, i) => String.fromCodePoint(0x4e_00 + ((i * 7919) % 20_000))).join(""),
        }),
      ],
    });
    expect(await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 })).toHaveLength(9);
    expect((await storage.activity.read({ streamId }))?.droppedSpansCount).toBe(1);
  });

  it("holds the span cap over several deliveries, and still takes the first step", async () => {
    const streamId = "cap-over-flushes";
    const now = new Date();
    const config = { ...DEFAULT_TRACE_STREAM_CONFIG, maxSpansPerTrace: 3 };
    const child = (i: number) =>
      span({ spanId: `aaaaaaaaaaaaaa${i}c`, parentSpanId: "aaaaaaaaaaaaaaff", startTs: now });
    await deliver({ streamId, now, config, spans: [child(1), child(2)] });
    await deliver({ streamId, now, config, spans: [child(3), child(4), child(5)] });
    const summaryOf = () => storage.summaries.getSummary({ streamId, traceId: TRACE_ID });
    const storedIds = async () =>
      (await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 })).map((s) => s.spanId);
    // Five steps ran, three are stored.
    expect((await summaryOf())?.spanCount).toBe(5);
    expect(await storedIds()).toHaveLength(3);
    // Stored steps that are sent again are recognized, also when the trace is full.
    await deliver({ streamId, now, config, spans: [child(1), child(2), child(3)] });
    expect((await summaryOf())?.spanCount).toBe(5);

    await deliver({
      streamId,
      now,
      config,
      spans: [child(6), span({ spanId: "aaaaaaaaaaaaaaff", name: "root", startTs: now })],
    });
    expect(await summaryOf()).toMatchObject({ spanCount: 7, rootSpanName: "root" });
    expect(await storedIds()).toHaveLength(4);
    expect(await storedIds()).toContain("aaaaaaaaaaaaaaff");
  });

  it("counts the failures of a trace that is past the span cap", async () => {
    const streamId = "cap-late-failures";
    const now = new Date();
    const config = { ...DEFAULT_TRACE_STREAM_CONFIG, maxSpansPerTrace: 10 };
    const batch = (n: number, status: "ok" | "error") =>
      Array.from({ length: 10 }, (_, i) =>
        span({
          spanId: `dddddddddddddd${n}${i}`,
          parentSpanId: "ddddddddddddddff",
          startTs: now,
          status: { code: status },
        }),
      );
    for (const n of [0, 1, 2]) {
      await deliver({ streamId, now, config, spans: batch(n, "ok") });
    }
    // Sampled out while everything was fine: the failure opens it again.
    await storage.summaries.markDecided({
      streamId,
      traceIds: [TRACE_ID],
      retained: false,
      decidedAt: now,
      settledBefore: new Date(Date.now() + 60_000),
    });
    await deliver({ streamId, now, config, spans: batch(3, "error") });

    expect(await storage.summaries.getSummary({ streamId, traceId: TRACE_ID })).toMatchObject({
      spanCount: 40,
      errorSpanCount: 10,
      hasError: true,
      retained: null,
    });
    const buckets = await test.db
      .select()
      .from(schema.traceOpMinuteBuckets)
      .where(eq(schema.traceOpMinuteBuckets.streamId, streamId));
    expect(buckets).toMatchObject([{ spanCount: 40, errorCount: 10 }]);
    // Ten steps and the first failure are stored, the other 29 are only counted.
    const stored = await storage.spans.listSpansForTrace({ streamId, traceId: TRACE_ID, limit: 100 });
    expect(stored).toHaveLength(11);
    expect(stored.filter((s) => s.statusCode === "error")).toHaveLength(1);
    expect((await storage.activity.read({ streamId }))?.droppedSpansCount).toBe(29);
  });

  it("counts names past the caps under (other), so the totals stay exact", async () => {
    const streamId = "cap-buckets";
    const now = new Date();
    const config = {
      ...DEFAULT_TRACE_STREAM_CONFIG,
      serviceCap: 1,
      operationCapPerService: 2,
    };
    // One known service with its two operations first, then names past the caps.
    await deliver({
      streamId,
      now,
      config,
      spans: ["op-a", "op-b"].map((name, i) =>
        span({ spanId: `bbbbbbbbbbbbbbb${i}`, name, startTs: now }),
      ),
    });
    await deliver({
      streamId,
      now,
      config,
      spans: Array.from({ length: 20 }, (_, i) =>
        span({
          spanId: `cccccccccccccc${String(i).padStart(2, "0")}`,
          name: `op-${i}`,
          startTs: now,
          ...(i < 10 ? {} : { resource: { serviceName: `svc-${i}` } }),
        }),
      ),
    });
    const rows = await test.db
      .select()
      .from(schema.traceOpMinuteBuckets)
      .where(eq(schema.traceOpMinuteBuckets.streamId, streamId));
    expect(
      rows
        .map((r) => `${r.serviceName} ${r.spanName} ${r.spanCount}`)
        .toSorted(),
    ).toEqual(["(other) (other) 10", "checkout (other) 10", "checkout op-a 1", "checkout op-b 1"]);
  });
});
