import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import path from "node:path";
import { isIntegrationEnabled, withTestDb } from "@checkstack/test-utils-backend";
import type { CallStatus } from "@checkstack/voice-common";
import { pruneCallRecords } from "./retention";
import { callRecords } from "./schema";
import * as schema from "./schema";

const migrationsFolder = path.join(import.meta.dir, "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("pruneCallRecords (Postgres)", () => {
  let testDb: Awaited<ReturnType<typeof withTestDb<typeof schema>>>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("deletes old finished calls in batches and keeps open and recent ones", async () => {
    const old = new Date("2026-01-01T00:00:00Z");
    const recent = new Date("2026-06-01T00:00:00Z");
    const call = (callId: string, status: CallStatus, updatedAt: Date) => ({
      callId,
      status,
      updatedAt,
      userId: "alice",
      providerId: "voice.fake",
      toAddress: "+100",
      compiledFlow: {
        flowId: "f",
        locale: "en",
        entryNodeId: "a",
        nodes: [],
        messages: {
          invalidKey: "Invalid key.",
          notUnderstood: "Sorry?",
          technicalFailure: "No idea.",
          technicalFailureAgain: "Still no idea.",
          notUnderstoodAgain: "Sorry??",
          keysHint: "Keys work too.",
          followUp: "More?",
          followUpWithKeys: "More, or a key?",
          goodbye: "Goodbye.",
          stillOpen: "The alert stays open.",
          confirmAcknowledge: "Shall I mark the alert as taken?",
        },
      },
      interpreterState: { status: "idle" as const, visits: {}, composed: {} },
    });
    await testDb.db.insert(callRecords).values([
      call("a", "completed", old),
      call("b", "failed", old),
      call("c", "busy", old),
      call("d", "queued", old),
      call("e", "answered", old),
      call("f", "completed", recent),
    ]);

    const removed = await pruneCallRecords({
      db: testDb.db,
      before: new Date("2026-03-01T00:00:00Z"),
      batch: 2,
    });

    expect(removed).toBe(3);
    const left = await testDb.db
      .select({ callId: callRecords.callId })
      .from(callRecords);
    expect(left.map((row) => row.callId).toSorted()).toEqual(["d", "e", "f"]);
  });
});
