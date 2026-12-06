import { describe, it, expect } from "bun:test";
import { DEFAULT_TRACE_STREAM_CONFIG } from "@checkstack/tracestream-common";
import type { Logger } from "@checkstack/backend-api";
import type { Storage } from "../storage";
import { runHotSweepPass } from "./retention";

const HOUR = 3_600_000;

interface FakeSummary {
  traceId: string;
  retained: boolean | null;
  lastSpanAt: Date;
  spansSweptAt: Date | null;
}

/**
 * In-memory stand-in for the sweep's storage ports with the REAL semantics
 * that caused the hang: deleting a trace's spans leaves its summary in place
 * (summaries outlive spans), so a sweep that re-lists by summary alone keeps
 * getting the same ids back. A call budget turns an endless loop into a
 * failing assertion instead of a hung test.
 */
function createFakeStorage({
  summaries,
  maxListCalls = 100,
}: {
  summaries: FakeSummary[];
  maxListCalls?: number;
}) {
  const streamId = "stream-1";
  const spans = new Map<string, number>(
    summaries.map((s) => [s.traceId, 1]),
  );
  let listCalls = 0;

  const storage = {
    streams: {
      listPolicies: async () => [
        { streamId, config: DEFAULT_TRACE_STREAM_CONFIG },
      ],
    },
    summaries: {
      listUnsweptUnretainedTracesBefore: async ({
        cutoff,
        limit,
      }: {
        streamId: string;
        cutoff: Date;
        limit: number;
      }) => {
        listCalls++;
        if (listCalls > maxListCalls) {
          throw new Error("hot sweep re-listed the same traces endlessly");
        }
        return summaries
          .filter(
            (s) =>
              s.retained === false &&
              s.spansSweptAt === null &&
              s.lastSpanAt < cutoff,
          )
          .toSorted((a, b) => a.lastSpanAt.getTime() - b.lastSpanAt.getTime())
          .slice(0, limit)
          .map((s) => s.traceId);
      },
      markSpansSwept: async ({
        traceIds,
        sweptAt,
      }: {
        streamId: string;
        traceIds: string[];
        sweptAt: Date;
      }) => {
        const ids = new Set(traceIds);
        for (const s of summaries) {
          if (ids.has(s.traceId)) s.spansSweptAt = sweptAt;
        }
      },
      deleteSummariesBefore: async () => 0,
    },
    spans: {
      deleteSpansOfTraces: async ({
        traceIds,
      }: {
        streamId: string;
        traceIds: string[];
      }) => {
        let deleted = 0;
        for (const id of traceIds) {
          deleted += spans.get(id) ?? 0;
          spans.delete(id);
        }
        return deleted;
      },
    },
  } as unknown as Storage;

  return { storage, spans, listCalls: () => listCalls };
}

const errors: string[] = [];
const logger = {
  error: (msg: string) => errors.push(msg),
  warn: () => {},
  info: () => {},
  debug: () => {},
} as unknown as Logger;

describe("runHotSweepPass", () => {
  it("terminates and sweeps every trace when more than one batch is due", async () => {
    errors.length = 0;
    const now = new Date("2026-12-06T12:00:00.000Z");
    const old = new Date(now.getTime() - 7 * HOUR); // past the 6h hot window
    const summaries: FakeSummary[] = Array.from({ length: 25 }, (_, i) => ({
      traceId: `t${i}`,
      retained: false,
      lastSpanAt: new Date(old.getTime() - i * 1000),
      spansSweptAt: null,
    }));
    const fake = createFakeStorage({ summaries });

    await runHotSweepPass({ storage: fake.storage, logger, now, batchSize: 10 });

    expect(errors).toEqual([]);
    expect(fake.spans.size).toBe(0);
    expect(summaries.every((s) => s.spansSweptAt?.getTime() === now.getTime())).toBe(true);
    // 10 + 10 + 5: the short page ends the loop without an extra empty read.
    expect(fake.listCalls()).toBe(3);
  });

  it("terminates when the due count is an exact multiple of the batch size", async () => {
    errors.length = 0;
    const now = new Date("2026-12-06T12:00:00.000Z");
    const old = new Date(now.getTime() - 7 * HOUR);
    const summaries: FakeSummary[] = Array.from({ length: 20 }, (_, i) => ({
      traceId: `t${i}`,
      retained: false,
      lastSpanAt: old,
      spansSweptAt: null,
    }));
    const fake = createFakeStorage({ summaries });

    await runHotSweepPass({ storage: fake.storage, logger, now, batchSize: 10 });

    expect(errors).toEqual([]);
    expect(fake.spans.size).toBe(0);
    expect(fake.listCalls()).toBe(3); // 10, 10, then the empty page
  });

  it("does not re-sweep already-swept traces on the next run", async () => {
    errors.length = 0;
    const now = new Date("2026-12-06T12:00:00.000Z");
    const old = new Date(now.getTime() - 7 * HOUR);
    const summaries: FakeSummary[] = Array.from({ length: 15 }, (_, i) => ({
      traceId: `t${i}`,
      retained: false,
      lastSpanAt: old,
      spansSweptAt: null,
    }));
    const fake = createFakeStorage({ summaries });

    await runHotSweepPass({ storage: fake.storage, logger, now, batchSize: 10 });
    const callsAfterFirst = fake.listCalls();
    await runHotSweepPass({
      storage: fake.storage,
      logger,
      now: new Date(now.getTime() + HOUR),
      batchSize: 10,
    });

    // The second run finds nothing due: one empty read, no re-walk.
    expect(fake.listCalls() - callsAfterFirst).toBe(1);
    expect(summaries.every((s) => s.spansSweptAt?.getTime() === now.getTime())).toBe(true);
  });

  it("leaves retained and still-hot traces alone", async () => {
    errors.length = 0;
    const now = new Date("2026-12-06T12:00:00.000Z");
    const summaries: FakeSummary[] = [
      { traceId: "old-unret", retained: false, lastSpanAt: new Date(now.getTime() - 7 * HOUR), spansSweptAt: null },
      { traceId: "old-ret", retained: true, lastSpanAt: new Date(now.getTime() - 7 * HOUR), spansSweptAt: null },
      { traceId: "recent-unret", retained: false, lastSpanAt: new Date(now.getTime() - 1 * HOUR), spansSweptAt: null },
      { traceId: "undecided", retained: null, lastSpanAt: new Date(now.getTime() - 7 * HOUR), spansSweptAt: null },
    ];
    const fake = createFakeStorage({ summaries });

    await runHotSweepPass({ storage: fake.storage, logger, now });

    expect([...fake.spans.keys()].toSorted()).toEqual(["old-ret", "recent-unret", "undecided"]);
  });
});
