/**
 * Integration test (real Postgres) for the dwell-store atomic claim.
 *
 * Part of the surgical integration lane (plan §14.4 #2). It pins the one
 * behavior fakes cannot model: the `DELETE … RETURNING` claim in
 * `dwell-store.ts` must be atomic, so that two concurrent `delete(id)` calls
 * (two pods, or the sweeper racing the queue consumer) result in EXACTLY ONE
 * returning a row. That is what stops the same dwell from firing twice.
 *
 * Gated behind `CHECKSTACK_IT=1` so the default `bun test` never runs it. The
 * `integration` CI job sets the flag and provides a real Postgres service
 * container. Connection comes from `CHECKSTACK_IT_PG_URL` (defaulting to the
 * `docker-compose-dev.yml` Postgres port).
 *
 * Each run isolates itself in a freshly migrated Postgres schema (set as the
 * pool's `search_path`, built from the package's real migrations) so it never
 * collides with a real deployment's tables and cleans up after itself.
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
import type { Pool } from "pg";

import { automationDwellTimers } from "../schema";
import { createDwellStore } from "./dwell-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "dwell-store atomic claim (real Postgres)",
  () => {
    let testDb: TestDb<{ automationDwellTimers: typeof automationDwellTimers }>;
    let pool: Pool;

    beforeAll(async () => {
      // The real migrations build the automations + dwell-timer tables (FK,
      // unique key and all) in a throwaway schema every pooled connection
      // resolves first, so the drizzle queries see them.
      testDb = await withTestDb({
        schema: { automationDwellTimers },
        migrationsFolder,
      });
      pool = testDb.pool;
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    it("two concurrent delete(id) calls → exactly one returns a row", async () => {
      const db = drizzle({
        client: pool,
        schema: { automationDwellTimers },
      });
      const store = createDwellStore(db);

      const automationId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO automations (id, name, definition)
           VALUES ($1, $2, $3)`,
        [automationId, "IT dwell automation", JSON.stringify({})],
      );

      // Arm a single dwell to claim.
      const armed = await store.arm({
        automationId,
        triggerId: "trigger-1",
        eventId: "incident.incident.created",
        contextKey: "sys-1",
        armedStatus: "degraded",
        payloadSnapshot: { hello: "world" },
        actorSnapshot: { kind: "system" },
        fireAt: new Date(Date.now() + 60_000),
      });
      expect(armed.created).toBe(true);

      // Fire two concurrent claims for the SAME id. Exactly one must win.
      const [a, b] = await Promise.all([
        store.delete(armed.id),
        store.delete(armed.id),
      ]);

      const winners = [a, b].filter(Boolean);
      expect(winners).toHaveLength(1);

      // And the row is gone — a third claim finds nothing.
      const third = await store.delete(armed.id);
      expect(third).toBe(false);
    });

    it("arming keeps the deadline, unless the dwell is from an earlier period", async () => {
      const store = createDwellStore(
        drizzle({ client: pool, schema: { automationDwellTimers } }),
      );
      const automationId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO automations (id, name, definition)
           VALUES ($1, $2, $3)`,
        [automationId, "IT dwell restart", JSON.stringify({})],
      );
      const arm = (restartBefore?: Date) =>
        store.arm({
          automationId,
          triggerId: "trigger-1",
          eventId: "incident.incident.created",
          contextKey: "sys-restart",
          armedStatus: "degraded",
          payloadSnapshot: { hello: "world" },
          actorSnapshot: { kind: "system" },
          fireAt: new Date(Date.now() + 60_000),
          restartBefore,
        });
      const first = await arm();
      expect(await arm(new Date(Date.now() - 60_000))).toMatchObject({
        id: first.id,
        created: false,
      });

      const next = await arm(new Date(Date.now() + 60_000));
      expect(next.created).toBe(true);
      expect(
        (await store.findByContextKey("sys-restart")).map(({ id }) => id),
      ).toEqual([next.id]);
    });
  },
);
