import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  createMockSignalService,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { DEFAULT_TRACE_STREAM_CONFIG } from "@checkstack/tracestream-common";
import type { NormalizedSpan } from "@checkstack/telemetry-common";
import * as schema from "../schema";
import { createStorage, type Storage } from "../storage";
import { createImportantEventRecorder } from "../events/recorder";
import { createIngestPipeline } from "../ingest/pipeline";
import { createTracestreamService } from "./service";
import { createTracestreamRouter } from "./router";

/**
 * End-to-end read path: a REAL span is ingested through the pipeline into
 * Postgres, then read back through the oRPC router via `call`, which runs the
 * contract's OUTPUT validation exactly as the HTTP / MCP transports do.
 *
 * Regression: `listServices` selected `max(last_seen_at)` as a raw `sql<Date>`
 * aggregate. Drizzle does not map raw sql, so pg returned a string and the
 * contract's `z.date()` rejected it ("Output validation failed") for every
 * stream with at least one span. Storage-level tests never ran the output
 * schema, so only a router-level read over real rows catches it.
 */

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const READ_RULE = "tracestream.stream.read";
const TRACE_ID = "6c9bb6b3e3d983f9432df48419e7a0e3";

describe.skipIf(!isIntegrationEnabled())("tracestream router reads (integration)", () => {
  let test: TestDb<typeof schema>;
  let storage: Storage;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
    storage = createStorage({ db: test.db });
  });
  afterAll(async () => {
    await test.dispose();
  });

  async function ingestOneSpan({
    streamId,
    now,
  }: {
    streamId: string;
    now: Date;
  }): Promise<void> {
    const signalService = createMockSignalService();
    const logger = createMockLogger();
    const pipeline = createIngestPipeline({
      storage,
      recorder: createImportantEventRecorder({
        store: storage.importantEvents,
        signalService,
        logger,
      }),
      signalService,
      logger,
      flushIntervalMs: 100_000,
    });
    const span: NormalizedSpan = {
      traceId: TRACE_ID,
      spanId: "bbbbbbbbbbbbbbb1",
      name: "GET /party",
      kind: "server",
      startTs: now,
      endTs: new Date(now.getTime() + 30),
      resource: { serviceName: "schwifty-api" },
    };
    pipeline.ingest({
      streamId,
      config: DEFAULT_TRACE_STREAM_CONFIG,
      now,
      spans: [span],
    });
    await pipeline.flushNow();
    pipeline.stop();
  }

  function buildRouter() {
    return createTracestreamRouter({
      service: createTracestreamService({ storage, logger: createMockLogger() }),
      authorizeSystemLinks: async () => {},
    });
  }

  const context = () =>
    createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });

  it("listServices returns the ingested service with a real Date lastSeenAt", async () => {
    const service = createTracestreamService({
      storage,
      logger: createMockLogger(),
    });
    const stream = await service.createStream({ name: "Router IT" });
    const now = new Date();
    await ingestOneSpan({ streamId: stream.id, now });

    const result = await call(
      buildRouter().listServices,
      { streamId: stream.id },
      { context: context() },
    );

    expect(result.services).toHaveLength(1);
    const [svc] = result.services;
    expect(svc!.serviceName).toBe("schwifty-api");
    expect(svc!.operationCount).toBe(1);
    expect(svc!.lastSeenAt).toBeInstanceOf(Date);
    // The catalog records a sighting at the span's END time.
    expect(svc!.lastSeenAt.getTime()).toBe(now.getTime() + 30);
  });

  it("listOperations returns the ingested operation through output validation", async () => {
    const service = createTracestreamService({
      storage,
      logger: createMockLogger(),
    });
    const stream = await service.createStream({ name: "Router IT ops" });
    const now = new Date();
    await ingestOneSpan({ streamId: stream.id, now });

    const result = await call(
      buildRouter().listOperations,
      { streamId: stream.id, serviceName: "schwifty-api" },
      { context: context() },
    );
    expect(result.operations.map((o) => o.spanName)).toEqual(["GET /party"]);
    expect(result.operations[0]!.lastSeenAt).toBeInstanceOf(Date);
  });
});
