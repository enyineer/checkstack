import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { telemetrySources } from "./schema";
import {
  createPushTokenVerifier,
  PUSH_SEEN_STAMP_THROTTLE_MS,
} from "./push-tokens";

const MIGRATIONS = path.join(import.meta.dir, "..", "drizzle");

// =============================================================================
// createPushTokenVerifier (db-backed - integration)
// =============================================================================

describe.skipIf(!isIntegrationEnabled())("createPushTokenVerifier (integration)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(telemetrySources);
  });

  async function insertPushRow(input: {
    id: string;
    sourceTypeId: string;
    tokenHash: string;
    enabled?: boolean;
    bindings?: { signal: "logs" | "metrics" | "traces"; streamId: string }[];
  }): Promise<void> {
    await testDb.db.insert(telemetrySources).values({
      id: input.id,
      sourceTypeId: input.sourceTypeId,
      name: input.id,
      config: {},
      bindings: input.bindings ?? [{ signal: "logs", streamId: "stream-1" }],
      enabled: input.enabled ?? true,
      pushTokenHash: input.tokenHash,
      pushTokenPrefix: input.tokenHash.slice(0, 8),
    });
  }

  it("resolves a token by hash, scoped to its source type", async () => {
    await insertPushRow({
      id: "a",
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
    });
    const verifier = createPushTokenVerifier({
      db: testDb.db,
      logger: createMockLogger(),
    });

    const hit = await verifier.lookupPushToken({
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
    });
    expect(hit).toEqual({
      sourceId: "a",
      bindings: [{ signal: "logs", streamId: "stream-1" }],
      enabled: true,
      revoked: false,
    });
  });

  it("does NOT resolve a token for a different source type (type scoping)", async () => {
    await insertPushRow({
      id: "a",
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
    });
    const verifier = createPushTokenVerifier({
      db: testDb.db,
      logger: createMockLogger(),
    });
    // Same hash, wrong type -> unknown (null).
    expect(
      await verifier.lookupPushToken({
        sourceTypeId: "logstream.otlp",
        tokenHash: "hash-a",
      }),
    ).toBeNull();
  });

  it("returns null for an unknown hash", async () => {
    const verifier = createPushTokenVerifier({
      db: testDb.db,
      logger: createMockLogger(),
    });
    expect(
      await verifier.lookupPushToken({
        sourceTypeId: "metricstream.otlp",
        tokenHash: "nope",
      }),
    ).toBeNull();
  });

  it("distinguishes a disabled instance (revoked, not unknown)", async () => {
    await insertPushRow({
      id: "a",
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
      enabled: false,
    });
    const verifier = createPushTokenVerifier({
      db: testDb.db,
      logger: createMockLogger(),
    });
    const hit = await verifier.lookupPushToken({
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
    });
    expect(hit).not.toBeNull();
    expect(hit?.enabled).toBe(false);
    expect(hit?.revoked).toBe(true);
  });

  it("recordPushSeen stamps lastRunAt then throttles within the window", async () => {
    await insertPushRow({
      id: "a",
      sourceTypeId: "metricstream.otlp",
      tokenHash: "hash-a",
    });
    let clock = new Date("2026-01-01T00:00:00.000Z");
    const verifier = createPushTokenVerifier({
      db: testDb.db,
      logger: createMockLogger(),
      now: () => clock,
    });

    await verifier.recordPushSeen("a");
    const afterFirst = await lastRunAt("a");
    expect(afterFirst?.toISOString()).toBe("2026-01-01T00:00:00.000Z");

    // Within the throttle window: no new stamp.
    clock = new Date(clock.getTime() + PUSH_SEEN_STAMP_THROTTLE_MS - 1);
    await verifier.recordPushSeen("a");
    expect((await lastRunAt("a"))?.toISOString()).toBe(
      "2026-01-01T00:00:00.000Z",
    );

    // Past the window: stamps again.
    clock = new Date(clock.getTime() + 2);
    await verifier.recordPushSeen("a");
    expect((await lastRunAt("a"))?.getTime()).toBe(clock.getTime());
  });

  async function lastRunAt(id: string): Promise<Date | null> {
    const [row] = await testDb.db
      .select({ lastRunAt: telemetrySources.lastRunAt })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, id))
      .limit(1);
    return row?.lastRunAt ?? null;
  }
});
