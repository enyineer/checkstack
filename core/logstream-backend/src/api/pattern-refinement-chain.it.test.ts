/**
 * PATTERN-REFINEMENT CHAIN (integration): real ingest through the pipeline
 * (parse -> buffer -> flush -> Drain classify -> pattern folds -> Postgres),
 * then reads of the persisted `log_patterns` rows.
 *
 * Regression for an observed split: two lines that refine one cluster
 * ("tRPC BAD_REQUEST partyRouter.getHistory", then "... partyRouter.join")
 * produced TWO rows - the specific one (count 1) and "tRPC BAD_REQUEST <*>"
 * (count 1) - because the pattern id was re-derived from the refined template.
 * The id is now fixed at the cluster's birth, so the row is refined in place.
 *
 * Also proves the stream's `patternMiningScope` reaches ingest and the
 * `maskLine` / `testPattern` previews.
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
import type { InstanceRuntime } from "@checkstack/backend-api";
import {
  DEFAULT_LOG_STREAM_CONFIG,
  parseNativeBody,
  type LogStreamConfig,
} from "@checkstack/logstream-common";
import { eq } from "drizzle-orm";
import * as schema from "../schema";
import { createStorage } from "../storage";
import { createImportantEventRecorder } from "../events/recorder";
import { createDrainEngine } from "../drain/engine";
import { createIngestPipeline } from "../ingest/pipeline";
import { createPatternOperations } from "./patterns";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const AT = new Date("2026-07-12T12:00:30.000Z");

describe.skipIf(!isIntegrationEnabled())(
  "logstream pattern refinement chain (integration)",
  () => {
    let test: TestDb<typeof schema>;

    beforeAll(async () => {
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
    });
    afterAll(async () => {
      await test.dispose();
    });

    async function setup({
      streamId,
      config,
    }: {
      streamId: string;
      config: LogStreamConfig;
    }) {
      const { db } = test;
      await db.insert(schema.logStreams).values({
        id: streamId,
        name: streamId,
        config,
        createdAt: CREATED,
        updatedAt: CREATED,
      });
      const logger = createMockLogger();
      const storage = createStorage({ db });
      const pipeline = createIngestPipeline({
        db,
        storage,
        drain: createDrainEngine({
          storage,
          cacheManager: undefined,
          instanceRuntime: undefined as unknown as InstanceRuntime,
          logger,
        }),
        recorder: createImportantEventRecorder({
          db,
          signalService: createMockSignalService(),
          logger,
        }),
        signalService: createMockSignalService(),
        logger,
        onIngestFlush: () => {},
        now: () => AT,
      });

      async function ingest(messages: string[]): Promise<void> {
        const { lines } = parseNativeBody({
          text: messages
            .map((message) => JSON.stringify({ level: "error", message }))
            .join("\n"),
          ndjson: true,
          config,
          now: AT,
        });
        pipeline.ingest({ streamId, lines, config, now: AT });
        await pipeline.flushNow();
        await pipeline.flushNow();
      }

      async function patterns() {
        return db
          .select({
            id: schema.logPatterns.id,
            template: schema.logPatterns.template,
            totalCount: schema.logPatterns.totalCount,
          })
          .from(schema.logPatterns)
          .where(eq(schema.logPatterns.streamId, streamId));
      }

      return { ingest, patterns, pipeline };
    }

    it("refines one row in place instead of orphaning the specific one", async () => {
      const { ingest, patterns, pipeline } = await setup({
        streamId: "refine-stream",
        config: DEFAULT_LOG_STREAM_CONFIG,
      });
      // Two separate flushes, like two lines arriving seconds apart.
      await ingest(["tRPC BAD_REQUEST partyRouter.getHistory"]);
      const [born] = await patterns();
      await ingest(["tRPC BAD_REQUEST partyRouter.join"]);
      pipeline.stop();

      const rows = await patterns();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: born!.id,
        template: "tRPC BAD_REQUEST <*>",
        totalCount: 2,
      });
    });

    it("firstLine scope mines the message line of multi-line bodies; previews agree", async () => {
      const streamId = "scope-stream";
      const config: LogStreamConfig = {
        ...DEFAULT_LOG_STREAM_CONFIG,
        patternMiningScope: "firstLine",
      };
      const { ingest, patterns, pipeline } = await setup({ streamId, config });
      const dump = (depth: number) =>
        [
          "Error: Party not found",
          ...Array.from({ length: depth }, (_, i) => `    at f${i} (/app/x.ts:${i}:1)`),
        ].join("\n");
      await ingest([dump(2), dump(6)]);
      pipeline.stop();

      const rows = await patterns();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        template: "Error: Party not found",
        totalCount: 2,
      });

      const ops = createPatternOperations({
        db: test.db,
        logger: createMockLogger(),
        findReferencingChecks: async () => [],
      });
      expect((await ops.maskLine({ streamId, body: dump(4) })).template).toBe(
        "Error: Party not found",
      );
      const tested = await ops.testPattern({
        streamId,
        template: "Error: Party not found",
        sampleLimit: 100,
      });
      expect(tested.matchCount).toBe(2);
    });
  },
);
