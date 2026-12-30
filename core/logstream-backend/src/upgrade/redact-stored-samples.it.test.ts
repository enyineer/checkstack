import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { redactStoredSamples } from "./redact-stored-samples";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const KEY = `ghp_${"a1B2".repeat(8)}`;

describe.skipIf(!isIntegrationEnabled())("redacting stored samples (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  it("redacts stored pattern and event samples, once", async () => {
    const now = new Date();
    await test.db.insert(schema.logPatterns).values(
      [`push failed token ${KEY}`, "Authorization: Bearer abc123def456ghi789", "task-force ok", KEY].map(
        (sample, i) => ({
          id: `p${i}`,
          streamId: "s1",
          template: "t",
          tokenCount: 1,
          firstSeenAt: now,
          lastSeenAt: now,
          sampleBody: sample,
        }),
      ),
    );
    await test.db.insert(schema.logImportantEvents).values({
      id: "e1",
      streamId: "s1",
      ts: now,
      type: "new_pattern",
      title: "New error pattern",
      detail: { template: "t", sample: `token ${KEY}` },
    });

    expect(await redactStoredSamples({ db: test.db, batchSize: 2 })).toEqual({
      patterns: 3,
      events: 1,
    });
    const rows = await test.db
      .select()
      .from(schema.logPatterns)
      .orderBy(schema.logPatterns.id);
    expect(rows.map((r) => r.sampleBody)).toEqual([
      "push failed token [redacted]",
      "Authorization: Bearer [redacted]",
      "task-force ok",
      "[redacted]",
    ]);
    const [event] = await test.db.select().from(schema.logImportantEvents);
    expect(event!.detail).toEqual({ template: "t", sample: "token [redacted]" });
    expect(await redactStoredSamples({ db: test.db })).toEqual({
      patterns: 0,
      events: 0,
    });
  });
});
