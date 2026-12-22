/** Integration test (real Postgres): skipped jobs are counted for the cluster. */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import path from "node:path";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { SkippedJobsRecorder, createPostgresSkippedJobsStore } from "./skipped-jobs";

const DAY = 86_400_000;

describe.skipIf(!isIntegrationEnabled())("skipped jobs (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: path.resolve(import.meta.dir, "../../drizzle"),
    });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("adds up what several pods skip, in one log line each, and forgets it after a week", async () => {
    const lines: string[] = [];
    let now = new Date("2026-03-10T12:00:00Z");
    const pod = () =>
      new SkippedJobsRecorder({
        store: createPostgresSkippedJobsStore({ db: testDb.db }),
        logger: { ...createMockLogger(), warn: (line: string) => void lines.push(line) },
        now: () => now,
      });
    const [a, b] = [pod(), pod()];
    const job = { queue: "q", consumerGroup: "p.tell" };
    for (let day = 1; day <= 5; day++) {
      a.record({ ...job, dueAt: new Date(now.getTime() - day * DAY) });
    }
    b.record({ ...job, dueAt: new Date(now.getTime() - 9 * DAY) });
    await Promise.all([a.flush(), b.flush()]);
    expect(lines).toHaveLength(2);
    expect(await a.list()).toEqual([
      { ...job, count: 6, oldestDueAt: new Date(now.getTime() - 9 * DAY), lastSkippedAt: now },
    ]);
    expect(await b.list()).toEqual(await a.list());

    now = new Date(now.getTime() + 8 * DAY);
    expect(await a.list()).toEqual([]);
    // A new outage counts from zero.
    a.record({ ...job, dueAt: new Date(now.getTime() - DAY) });
    await a.flush();
    expect((await a.list())[0]).toMatchObject({ count: 1, oldestDueAt: new Date(now.getTime() - DAY) });
  });
});
