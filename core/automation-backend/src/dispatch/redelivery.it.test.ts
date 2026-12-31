/**
 * Integration test (real Postgres) for events the queue delivers twice: the
 * unique `dispatch_key` of runs and of window occurrences. Gated behind
 * `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";

import * as schema from "../schema";
import { createRunStore } from "./run-state";
import { createWindowStore } from "./window-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("redelivered events (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let automationId: string;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    const [row] = await testDb.db
      .insert(schema.automations)
      .values({
        name: "redelivery",
        definition: { name: "redelivery", triggers: [], conditions: [], actions: [] } as never,
      })
      .returning({ id: schema.automations.id });
    automationId = row!.id;
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("keeps one run per delivery, and any number of manual ones", async () => {
    const store = createRunStore(testDb.db);
    const run = (dispatchKey?: string) =>
      store.createRun({
        automationId,
        triggerId: "t",
        triggerEventId: "x.y",
        triggerPayload: {},
        contextKey: null,
        dispatchKey,
      });
    expect(await store.hasRunFor({ automationId, dispatchKey: "e1:t" })).toBe(false);
    await run("e1:t");
    expect(await store.hasRunFor({ automationId, dispatchKey: "e1:t" })).toBe(true);
    expect(await store.hasRunFor({ automationId: "other", dispatchKey: "e1:t" })).toBe(false);
    // Two pods past the check at once: the second insert fails.
    await expect(run("e1:t")).rejects.toThrow();
    await run("e2:t");
    await run();
    await run();
  });

  it("counts a window occurrence once, with the answer it got first", async () => {
    const store = createWindowStore(testDb.db);
    const base = Date.now();
    const record = (n: number, minute = n) =>
      store.recordAndCount({
        automationId,
        triggerId: "t",
        eventId: "x.y",
        contextKey: "sys",
        dispatchKey: `e${n}:t`,
        occurredAt: new Date(base + minute * 60_000),
        windowMinutes: 60,
        threshold: 3,
        refire: "once",
      });
    expect(await record(1)).toBe(false);
    expect(await record(2)).toBe(false);
    expect(await record(3)).toBe(true);
    expect(await record(4)).toBe(false);
    expect(await record(3, 20)).toBe(true);
    expect(await record(4, 20)).toBe(false);
    expect(await record(5)).toBe(false);
    const rows = await testDb.db.select().from(schema.automationWindowEvents);
    expect(rows).toHaveLength(5);
  });
});
