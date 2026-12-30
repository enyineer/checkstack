/**
 * Migration 0027 against a REAL Postgres, through the real migrator: automations
 * whose `numeric_state` trigger has no id keep working after migration 0020
 * moved the trigger to the health-check plugin, which changed the derived id.
 *
 * - FROM 0.149: a populated database runs the whole rest of the chain.
 * - FROM 0026: migration 0020 ran earlier, and some automations were adapted to
 *   the new id or were started with it since.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { z } from "zod";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { deriveTriggerId } from "./dispatch/trigger-subscriber";
import { rewriteMovedTriggerIds } from "./migration/moved-trigger-ids";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const LAST_0_149_TAG = "0011_chilly_stryfe";
const PREVIOUS_TAG = "0026_chief_storm";
const MIGRATION_TAG = "0027_keep_numeric_state_trigger_id";

const OLD_EVENT = "automation.numeric_state";
const NEW_EVENT = "healthcheck.numeric_state";
const OLD_ID = "automation_numeric_state";
const NEW_ID = "healthcheck_numeric_state";

const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder whose journal ends at `lastTag`. */
function folderUpTo(lastTag: string): string {
  const journal = JournalSchema.parse(
    JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
  );
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (cut === -1) throw new Error(`no migration ${lastTag}`);
  const dir = mkdtempSync(join(tmpdir(), "automation-chain-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut + 1) }),
  );
  return dir;
}

interface StoredTrigger {
  event: string;
  id?: string;
}
interface Case {
  triggers: StoredTrigger[];
  /** The condition of the automation's step. */
  when: string;
  /** Trigger ids a pending `for` timer and a counted `window` event have. */
  rows?: string[];
}
type Cases = Record<string, Case>;

const definitionOf = ({ triggers, when }: Case) => ({
  triggers,
  actions: [{ choose: [{ when, sequence: [] }] }],
});

async function insertCases({ pool, cases, event }: { pool: Pool; cases: Cases; event: string }) {
  for (const [name, item] of Object.entries(cases)) {
    await pool.query(`INSERT INTO automations (id, name, definition) VALUES ($1, $1, $2::jsonb)`, [
      name,
      JSON.stringify(definitionOf(item)),
    ]);
    for (const [index, triggerId] of (item.rows ?? []).entries()) {
      await pool.query(
        `INSERT INTO automation_dwell_timers
           (id, automation_id, trigger_id, event_id, context_key, payload_snapshot, actor_snapshot, fire_at)
         VALUES ($1, $2, $3, $4, $5, '{}', '{}', now() + interval '1 hour')`,
        [`${name}-${index}`, name, triggerId, event, `sys-${index}`],
      );
      await pool.query(
        `INSERT INTO automation_window_events (id, automation_id, trigger_id, event_id, context_key)
         VALUES ($1, $2, $3, $4, 'sys')`,
        [`${name}-${index}`, name, triggerId, event],
      );
    }
  }
}

/** Per automation: the ids its triggers go by, and those its timers and events have. */
async function readState({ pool }: { pool: Pool }) {
  const { rows } = await pool.query<{
    id: string;
    definition: { triggers: StoredTrigger[]; actions: unknown };
    timers: string[];
    events: string[];
  }>(
    `SELECT id, definition,
       ARRAY(SELECT trigger_id FROM automation_dwell_timers d WHERE d.automation_id = a.id ORDER BY d.id) AS timers,
       ARRAY(SELECT trigger_id FROM automation_window_events w WHERE w.automation_id = a.id ORDER BY w.id) AS events
     FROM automations a`,
  );
  return Object.fromEntries(
    rows.map(({ id, definition, timers, events }) => [
      id,
      {
        definition,
        ids: definition.triggers.map((trigger) => trigger.id ?? deriveTriggerId(trigger)),
        timers,
        events,
      },
    ]),
  );
}

describe.skipIf(!isIntegrationEnabled())("migration 0027: the id of numeric_state triggers", () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  /** Migrate to `from`, add the automations, then run the rest of the chain. */
  async function upgrade({ from, cases, event }: { from: string; cases: Cases; event: string }) {
    const folder = folderUpTo(from);
    cleanups.push(async () => rmSync(folder, { recursive: true, force: true }));
    const schemaName = `it_numeric_${crypto.randomUUID().replaceAll("-", "")}`;
    const before = await withTestDb({ schema, migrationsFolder: folder, schemaName });
    cleanups.push(() => before.pool.end());
    await insertCases({ pool: before.pool, cases, event });
    const after: TestDb<typeof schema> = await withTestDb({ schema, migrationsFolder, schemaName });
    cleanups.push(() => after.dispose());
    return after.pool;
  }

  describe("a database from 0.149", () => {
    const refersToId = `trigger.id == "${OLD_ID}"`;
    const cases: Cases = {
      refers: { triggers: [{ event: OLD_EVENT }, { event: "incident.created" }], when: refersToId, rows: [OLD_ID] },
      pending: { triggers: [{ event: OLD_EVENT }], when: "true", rows: [OLD_ID] },
      named: { triggers: [{ id: "slow", event: OLD_EVENT }], when: 'trigger.id == "slow"', rows: ["slow"] },
      other: { triggers: [{ event: "incident.created" }], when: "true" },
    };
    let state: Awaited<ReturnType<typeof readState>>;
    beforeAll(async () => {
      state = await readState({ pool: await upgrade({ from: LAST_0_149_TAG, cases, event: OLD_EVENT }) });
    });

    it("keeps the id a condition refers to, with the pending timer and counted events", () => {
      expect(state.refers).toEqual({
        definition: {
          triggers: [{ id: OLD_ID, event: NEW_EVENT }, { event: "incident.created" }],
          actions: [{ choose: [{ when: refersToId, sequence: [] }] }],
        },
        ids: [OLD_ID, "incident_created"],
        timers: [OLD_ID],
        events: [OLD_ID],
      });
    });

    it("moves the timer and events of a trigger whose id nothing refers to", () => {
      expect(state.pending).toMatchObject({ ids: [NEW_ID], timers: [NEW_ID], events: [NEW_ID] });
    });

    it("leaves a trigger with an id and other triggers alone", () => {
      expect(state.named).toMatchObject({ ids: ["slow"], timers: ["slow"], events: ["slow"] });
      expect(state.other?.definition).toEqual(definitionOf(cases.other!));
    });

    it("gives a GitOps file of the same automation the same triggers", () => {
      for (const [name, item] of Object.entries(cases)) {
        expect(rewriteMovedTriggerIds(definitionOf(item)).definition).toEqual(
          state[name]!.definition,
        );
      }
    });
  });

  describe("a database that ran migration 0020 before", () => {
    const cases: Cases = {
      // Not adapted; a timer was armed under the new derived id since.
      refers: { triggers: [{ event: NEW_EVENT }], when: `trigger.id == "${OLD_ID}"`, rows: [OLD_ID, NEW_ID] },
      adapted: { triggers: [{ event: NEW_EVENT }], when: `trigger.id == "${NEW_ID}"`, rows: [OLD_ID, NEW_ID] },
      both: {
        triggers: [{ event: NEW_EVENT }],
        when: `trigger.id == "${OLD_ID}" || trigger.id == "${NEW_ID}"`,
        rows: [NEW_ID],
      },
      pinned: { triggers: [{ id: OLD_ID, event: NEW_EVENT }], when: `trigger.id == "${OLD_ID}"`, rows: [OLD_ID] },
      created: { triggers: [{ event: NEW_EVENT }], when: "true", rows: [NEW_ID] },
      // The id is taken by another trigger: a second one would be ambiguous.
      taken: {
        triggers: [{ event: NEW_EVENT }, { id: OLD_ID, event: "incident.created" }],
        when: `trigger.id == "${OLD_ID}"`,
        rows: [NEW_ID],
      },
    };
    let pool: Pool;
    let state: Awaited<ReturnType<typeof readState>>;
    beforeAll(async () => {
      pool = await upgrade({ from: PREVIOUS_TAG, cases, event: NEW_EVENT });
      state = await readState({ pool });
    });

    it("gives the trigger the id its condition still refers to", () => {
      expect(state.refers).toMatchObject({
        definition: { triggers: [{ id: OLD_ID, event: NEW_EVENT }] },
        timers: [OLD_ID, OLD_ID],
        events: [OLD_ID, OLD_ID],
      });
    });

    it("leaves automations alone that use the new id", () => {
      for (const name of ["adapted", "both", "pinned", "created", "taken"]) {
        expect({ name, definition: state[name]?.definition }).toEqual({
          name,
          definition: definitionOf(cases[name]!),
        });
      }
      expect(state.adapted).toMatchObject({ timers: [NEW_ID, NEW_ID], events: [NEW_ID, NEW_ID] });
      expect(state.both).toMatchObject({ timers: [NEW_ID], events: [NEW_ID] });
      expect(state.pinned).toMatchObject({ timers: [OLD_ID], events: [OLD_ID] });
      expect(state.created).toMatchObject({ timers: [NEW_ID], events: [NEW_ID] });
      expect(state.taken).toMatchObject({ timers: [NEW_ID], events: [NEW_ID] });
    });

    it("changes nothing when it runs again, and keeps one timer per system", async () => {
      await pool.query(
        `INSERT INTO automation_dwell_timers
           (id, automation_id, trigger_id, event_id, context_key, payload_snapshot, actor_snapshot, fire_at)
         VALUES ('twice', 'adapted', $1, $2, 'sys-0', '{}', '{}', now())`,
        [OLD_ID, NEW_EVENT],
      );
      const before = await readState({ pool });
      const statements = readFileSync(join(migrationsFolder, `${MIGRATION_TAG}.sql`), "utf8");
      for (const statement of statements.split("--> statement-breakpoint")) {
        await pool.query(statement);
      }
      expect(await readState({ pool })).toEqual(before);
    });
  });
});
