/**
 * PATTERN-MUTE E2E CHAIN (integration): muting a pattern via the API handler,
 * then real ingest through the pipeline (parse -> buffer -> flush -> Drain
 * classify -> severity/pattern folds -> Postgres), then the `window-metrics`
 * collector + an error-rate assertion over the stored buckets.
 *
 * Proves the four mute guarantees compose against a real database:
 *  1. muted lines are still stored as raw events and stay queryable,
 *  2. the pattern itself keeps counting (pattern buckets) and lists as muted,
 *  3. the error-count / error-rate metrics (and an assertion on them) ignore
 *     the muted lines, and
 *  4. unmuting restores counting from that point on (forward-only: the lines
 *     ingested while muted stay excluded).
 *
 * Uses the DEFAULT in-process flush executor (see pattern-metric-chain.it.test).
 */

import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  createMockSignalService,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { type InstanceRuntime } from "@checkstack/backend-api";
import {
  DEFAULT_LOG_STREAM_CONFIG,
  parseNativeBody,
} from "@checkstack/logstream-common";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../schema";
import { createStorage } from "../storage";
import { createImportantEventRecorder } from "../events/recorder";
import { createDrainEngine } from "../drain/engine";
import { createIngestPipeline } from "../ingest/pipeline";
import { createPatternOperations, computeUserPatternId } from "./patterns";
import { loadStreamHandle, createDbReader } from "../health/reader";
import { WindowMetricsCollector } from "../health/window-metrics-collector";
import type { LogStreamHealthClient } from "../health/strategy";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
/** Evaluate one rule with the v2 engine; `passed` mirrors the old helper. */
function ruleOutcome({
  rule,
  result,
}: {
  rule: unknown;
  result: object;
}): { passed: boolean; actual: unknown } {
  const evaluation = evaluateAssertionSet({
    set: normalizeAssertionSet([rule]),
    result: { ...result },
  });
  return {
    passed: evaluation.verdict === "healthy",
    actual: evaluation.rules[0]?.actual,
  };
}


const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const STREAM = "pattern-mute-chain-stream";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const TEMPLATE = "retry <*> failed";
// Two ingest rounds in two different minutes; the collector window covers both.
const MUTED_ROUND = new Date("2026-07-12T12:00:30.000Z");
const UNMUTED_ROUND = new Date("2026-07-12T12:01:30.000Z");
const COLLECTOR_NOW = new Date("2026-07-12T12:01:45.000Z");
const ACTOR = { type: "user" as const, id: "u-ops", name: "Ops" };

describe.skipIf(!isIntegrationEnabled())(
  "logstream pattern-mute chain (integration)",
  () => {
    let test: TestDb<typeof schema>;

    beforeAll(async () => {
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
      await test.db.insert(schema.logStreams).values({
        id: STREAM,
        name: "Pattern Mute Chain IT",
        config: DEFAULT_LOG_STREAM_CONFIG,
        createdAt: CREATED,
        updatedAt: CREATED,
      });
    });
    afterAll(async () => {
      await test.dispose();
    });

    it("stores muted lines, excludes them from the error metrics, and unmute restores counting", async () => {
      const { db } = test;
      const logger = createMockLogger();
      const storage = createStorage({ db });
      // The engine's mute clock follows the ingest clock of each round.
      let clock = MUTED_ROUND;
      const drain = createDrainEngine({
        storage,
        cacheManager: undefined,
        instanceRuntime: undefined as unknown as InstanceRuntime,
        logger,
        now: () => clock.getTime(),
      });
      const pipeline = createIngestPipeline({
        db,
        storage,
        drain,
        recorder: createImportantEventRecorder({
          db,
          signalService: createMockSignalService(),
          logger,
        }),
        signalService: createMockSignalService(),
        logger,
        onIngestFlush: () => {},
        now: () => clock,
      });
      const ops = createPatternOperations({
        db,
        logger,
        findReferencingChecks: async () => ["Retry watcher"],
        now: () => clock,
      });

      // A user pattern gives the noisy line a stable, known id.
      await ops.createPattern({ streamId: STREAM, template: TEMPLATE }, { emitHook: async () => {} });
      const patternId = computeUserPatternId({ streamId: STREAM, template: TEMPLATE });
      drain.upsertUserPattern({ streamId: STREAM, template: TEMPLATE });

      // 1) Mute it through the real API handler (durable row + result DTO).
      const muteResult = await ops.setPatternMuted(
        { streamId: STREAM, patternId, muted: true, reason: "known flaky retry" },
        { actor: ACTOR, emitHook: async () => {} },
      );
      expect(muteResult.mute).toMatchObject({
        mutedBy: ACTOR,
        reason: "known flaky retry",
        until: null,
      });
      expect(muteResult.referencingChecks).toEqual(["Retry watcher"]);
      // In production the patterns-changed hook delivers this to every pod's
      // engine; drive it directly on this pod (as the metric chain test does).
      drain.setPatternMute({ streamId: STREAM, patternId, mute: { untilMs: null } });

      async function ingestRound(at: Date): Promise<void> {
        clock = at;
        const ndjson = [
          { level: "error", message: "retry 1 failed" },
          { level: "error", message: "retry 2 failed" },
          { level: "error", message: "retry 3 failed" },
          { level: "error", message: "database connection refused" },
        ]
          .map((l) => JSON.stringify(l))
          .join("\n");
        const { lines } = parseNativeBody({
          text: ndjson,
          ndjson: true,
          config: DEFAULT_LOG_STREAM_CONFIG,
          now: at,
        });
        const { accepted } = pipeline.ingest({
          streamId: STREAM,
          lines,
          config: DEFAULT_LOG_STREAM_CONFIG,
          now: at,
        });
        expect(accepted).toBe(4);
        await pipeline.flushNow();
        await pipeline.flushNow();
      }

      async function collect() {
        const handle = await loadStreamHandle({ db, streamId: STREAM });
        const client: LogStreamHealthClient = {
          streamId: STREAM,
          reader: createDbReader({ db, storage, handle: handle! }),
          exec: () => Promise.reject(new Error("window-metrics uses the reader")),
        };
        const { result, error } = await new WindowMetricsCollector(
          () => COLLECTOR_NOW,
        ).execute({ config: { windowSeconds: 300 }, client, pluginId: "logstream" });
        expect(error).toBeUndefined();
        return result!;
      }

      // 2) Ingest while muted.
      await ingestRound(MUTED_ROUND);

      // Muted lines are still stored as raw events and queryable by pattern.
      const storedMuted = await db
        .select({ body: schema.logEvents.body })
        .from(schema.logEvents)
        .where(
          and(
            eq(schema.logEvents.streamId, STREAM),
            eq(schema.logEvents.patternId, patternId),
          ),
        );
      expect(storedMuted).toHaveLength(3);

      // The pattern itself keeps counting.
      const [patternTotal] = await db
        .select({ total: sql<string>`coalesce(sum(${schema.logPatternBuckets.count}), 0)` })
        .from(schema.logPatternBuckets)
        .where(eq(schema.logPatternBuckets.patternId, patternId));
      expect(Number(patternTotal?.total)).toBe(3);

      // The error metrics only see the one unmuted error line.
      const whileMuted = await collect();
      expect(whileMuted.errorCount).toBe(1);
      expect(whileMuted.totalCount).toBe(1);
      const assertion = { field: "errorCount", operator: "lessThan", value: 2 } as const;
      expect(ruleOutcome({ rule: assertion, result: whileMuted }).passed).toBe(true);

      // 3) Unmute: counting resumes for lines ingested from now on.
      clock = UNMUTED_ROUND;
      const unmuted = await ops.setPatternMuted(
        { streamId: STREAM, patternId, muted: false },
        { actor: ACTOR, emitHook: async () => {} },
      );
      expect(unmuted.mute).toBeNull();
      drain.setPatternMute({ streamId: STREAM, patternId, mute: null });
      const [row] = await db
        .select({ mutedAt: schema.logPatterns.mutedAt })
        .from(schema.logPatterns)
        .where(eq(schema.logPatterns.id, patternId));
      expect(row?.mutedAt).toBeNull();

      await ingestRound(UNMUTED_ROUND);
      pipeline.stop();

      // Round 1 muted lines stay excluded (forward-only); round 2 counts fully.
      const afterUnmute = await collect();
      expect(afterUnmute.errorCount).toBe(1 + 4);
      expect(ruleOutcome({ rule: assertion, result: afterUnmute }).passed).toBe(false);

      // Every line of both rounds is stored.
      const [stored] = await db
        .select({ n: sql<string>`count(*)` })
        .from(schema.logEvents)
        .where(eq(schema.logEvents.streamId, STREAM));
      expect(Number(stored?.n)).toBe(8);
    });
  },
);
