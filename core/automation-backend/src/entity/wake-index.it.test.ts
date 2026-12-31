/**
 * Integration test (real Postgres) for the wake-index arm race + lookup.
 *
 * Part of the surgical integration lane (plan §14.4 #3). It pins the two
 * behaviors fakes cannot model against real Postgres:
 *
 *   1. The `(wait_lock_id, ref)` UNIQUE index + `ON CONFLICT DO NOTHING`
 *      arm: concurrent inserts of the SAME pair must leave EXACTLY ONE row
 *      (the arm race must not double-insert).
 *   2. The key-intersection lookup join (§8.2) returns the owning
 *      `kind: "until"` wait lock for a changed `kind:id` ref, including the
 *      kind-level wildcard.
 *
 * Gated behind `CHECKSTACK_IT=1` so the default `bun test` never runs it. The
 * `integration` CI job sets the flag and provides a real Postgres service.
 * Connection comes from `CHECKSTACK_IT_PG_URL` (defaulting to the
 * `docker-compose-dev.yml` Postgres port). Each run isolates itself in a
 * freshly migrated Postgres schema and cleans up after itself.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";

import * as schema from "../schema";
import {
  automationRunState,
  automationRunSteps,
  automationRuns,
  automationWaitLocks,
  automationWakeIndex,
  automationDwellTimers,
} from "../schema";
import { createRunStore } from "../dispatch/run-state";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "wake-index arm race + intersection lookup (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let pool: Pool;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    function makeStore() {
      const db = drizzle({
        client: pool,
        schema: {
          automationRuns,
          automationRunSteps,
          automationWaitLocks,
          automationRunState,
          automationWakeIndex,
          automationDwellTimers,
        },
      });
      return createRunStore(db);
    }

    async function seedRun(): Promise<string> {
      const automationId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO automations (id, name, definition)
           VALUES ($1, $2, $3)`,
        [automationId, "IT wake automation", JSON.stringify({})],
      );
      const store = makeStore();
      return store.createRun({
        automationId,
        triggerId: "t",
        triggerEventId: "test.event",
        triggerPayload: {},
        contextKey: "sys-1",
      });
    }

    it("intersection lookup returns the owning until-lock for a concrete ref", async () => {
      const store = makeStore();
      const runId = await seedRun();
      await store.createWaitLockWithWakeRefs({
        runId,
        actionPath: "actions[0]",
        eventId: "@@until",
        contextKey: "sys-1",
        timeoutAt: null,
        waitConfig: {
          condition: "state.health['sys-1'].status == 'healthy'",
          continueOnTimeout: true,
        },
        wakeRefs: ["health:sys-1", "incident:inc-9"],
      });

      const byExact = await store.findWaitLocksByWakeRef("health:sys-1");
      expect(byExact).toHaveLength(1);
      expect(byExact[0]?.runId).toBe(runId);

      const byOther = await store.findWaitLocksByWakeRef("incident:inc-9");
      expect(byOther).toHaveLength(1);

      const noMatch = await store.findWaitLocksByWakeRef("health:other");
      expect(noMatch).toHaveLength(0);
    });

    it("matches a kind-level wildcard wait", async () => {
      const store = makeStore();
      const runId = await seedRun();
      await store.createWaitLockWithWakeRefs({
        runId,
        actionPath: "actions[0]",
        eventId: "@@until",
        contextKey: null,
        timeoutAt: null,
        waitConfig: {
          condition: "state.slo[trigger.id].budget < 10",
          continueOnTimeout: true,
        },
        wakeRefs: ["slo:*"],
      });
      const matched = await store.findWaitLocksByWakeRef("slo:obj-42");
      expect(matched.some((l) => l.runId === runId)).toBe(true);
    });

    it("concurrent same-(lock, ref) inserts leave exactly one row", async () => {
      const runId = await seedRun();
      const store = makeStore();
      // First, create the wait lock with one ref.
      const lockId = await store.createWaitLockWithWakeRefs({
        runId,
        actionPath: "actions[0]",
        eventId: "@@until",
        contextKey: "sys-1",
        timeoutAt: null,
        waitConfig: {
          condition: "state.health['sys-1'].status == 'healthy'",
          continueOnTimeout: true,
        },
        wakeRefs: ["health:sys-1"],
      });

      // Now race many concurrent inserts of the SAME (lock, ref) pair under
      // ON CONFLICT DO NOTHING — the unique index must collapse them to one.
      const db = drizzle({
        client: pool,
        schema: { automationWakeIndex },
      });
      await Promise.all(
        Array.from({ length: 8 }, () =>
          db
            .insert(automationWakeIndex)
            .values({ waitLockId: lockId, ref: "health:sys-1" })
            .onConflictDoNothing({
              target: [
                automationWakeIndex.waitLockId,
                automationWakeIndex.ref,
              ],
            }),
        ),
      );

      const rows = await db
        .select()
        .from(automationWakeIndex)
        .where(
          and(
            eq(automationWakeIndex.waitLockId, lockId),
            eq(automationWakeIndex.ref, "health:sys-1"),
          ),
        );
      expect(rows).toHaveLength(1);
    });
  },
);
