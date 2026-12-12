/**
 * The artifact store's identity / lifecycle / listing SQL against a REAL
 * Postgres: `findLatest` (key, state, source), `close`, the lifecycle close
 * and backfill, and `list` (read scope applied before the page is cut, keyset
 * paging without skips or repeats).
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import * as schema from "./schema";
import { createArtifactStore, type ArtifactStore } from "./artifact-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

let testDb: TestDb<typeof schema>;
let pool: Pool;
let store: ArtifactStore;

async function insert({
  id,
  automationId = "auto-1",
  type = "test.issue",
  key = null,
  lifecycleEntity = null,
  data = {},
  createdAt,
  closed = false,
}: {
  id: string;
  automationId?: string;
  type?: string;
  key?: string | null;
  lifecycleEntity?: string | null;
  data?: Record<string, unknown>;
  createdAt: string;
  closed?: boolean;
}): Promise<void> {
  await pool.query(
    `INSERT INTO automation_artifacts
       (id, automation_id, run_id, step_id, action_id, artifact_type, data, key, lifecycle_entity, closed_at, created_at)
     VALUES ($1, $2, 'run', 'step', 'a', $3, $4::jsonb, $5, $6, $7, $8)`,
    [id, automationId, type, JSON.stringify(data), key, lifecycleEntity, closed ? createdAt : null, createdAt],
  );
}

describe.skipIf(!isIntegrationEnabled())("artifact store (shared Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    pool = testDb.pool;
    const db = testDb.db;
    store = createArtifactStore(db);
  });

  beforeEach(async () => {
    // CASCADE clears the runs, steps and artifacts that reference automations.
    await pool.query(`TRUNCATE automations CASCADE`);
    await pool.query(
      `INSERT INTO automations (id, name, definition) VALUES ('auto-1', 'One', '{}'), ('auto-2', 'Two', '{}'), ('auto-3', 'Three', '{}')`,
    );
    // The run and step every seeded artifact points at (the real schema's
    // foreign keys require them).
    await pool.query(
      `INSERT INTO automation_runs (id, automation_id, trigger_id, trigger_event_id, trigger_payload)
       VALUES ('run', 'auto-1', 't', 'e', '{}')`,
    );
    await pool.query(
      `INSERT INTO automation_run_steps (id, run_id, action_path, action_kind)
       VALUES ('step', 'run', '0', 'action')`,
    );
  });

  afterAll(async () => {
    await testDb?.dispose();
  });

  it("findLatest: newest by key and state, within the source", async () => {
    await insert({ id: "a", key: "sys-1", createdAt: "2026-01-01 00:00:00" });
    await insert({ id: "b", key: "sys-1", createdAt: "2026-01-02 00:00:00" });
    await insert({ id: "c", key: "sys-1", createdAt: "2026-01-03 00:00:00", closed: true });
    await insert({ id: "d", key: "sys-2", createdAt: "2026-01-04 00:00:00" });
    await insert({ id: "e", key: "sys-1", automationId: "auto-2", createdAt: "2026-01-05 00:00:00" });

    const own = { kind: "automation", automationId: "auto-1" } as const;
    const find = (input: Partial<Parameters<ArtifactStore["findLatest"]>[0]>) =>
      store.findLatest({ artifactType: "test.issue", source: own, state: "open", ...input });

    expect((await find({ keys: ["sys-1"] }))?.id).toBe("b");
    expect((await find({ keys: ["sys-1"], state: "closed" }))?.id).toBe("c");
    expect((await find({ keys: ["sys-1"], state: "any" }))?.id).toBe("c");
    expect((await find({}))?.id).toBe("d");
    expect(await find({ keys: [] })).toBeUndefined();
    expect(
      (await find({ keys: ["sys-1"], source: { kind: "scope", scope: { kind: "ids", ids: ["auto-2"] } } }))?.id,
    ).toBe("e");
    expect(
      (
        await find({
          keys: ["sys-1"],
          source: { kind: "scope", scope: { kind: "all", except: ["auto-2"] } },
        })
      )?.id,
    ).toBe("b");
    expect(
      await find({ keys: ["sys-1"], source: { kind: "scope", scope: { kind: "ids", ids: [] } } }),
    ).toBeUndefined();
  });

  it("close: only an open artifact of the named automation", async () => {
    await insert({ id: "a", createdAt: "2026-01-01 00:00:00" });
    expect(await store.close({ artifactId: "a", automationId: "auto-2" })).toBe(false);
    expect(await store.close({ artifactId: "a", automationId: "auto-1" })).toBe(true);
    expect(await store.close({ artifactId: "a", automationId: "auto-1" })).toBe(false);
    expect((await store.getById("a"))?.closedAt).not.toBeNull();
  });

  it("lifecycle: backfills markers, lists open entity ids, closes set-based", async () => {
    await insert({ id: "old", type: "incident.incident", data: { incidentId: "i-1" }, createdAt: "2026-01-01 00:00:00" });
    await insert({ id: "blank", type: "incident.incident", data: { incidentId: "" }, createdAt: "2026-01-01 00:00:00" });
    await insert({
      id: "marked",
      type: "incident.incident",
      lifecycleEntity: "incident:i-2",
      data: { incidentId: "i-2" },
      createdAt: "2026-01-02 00:00:00",
    });
    await insert({
      id: "other-type",
      type: "test.issue",
      lifecycleEntity: "incident:i-1",
      createdAt: "2026-01-02 00:00:00",
    });

    const backfilled = await store.backfillLifecycleEntity({
      artifactType: "incident.incident",
      entityKind: "incident",
      idField: "incidentId",
    });
    expect(backfilled).toEqual([{ id: "old", entityId: "i-1" }]);
    expect(
      (await store.openLifecycleEntityIds({ artifactType: "incident.incident", entityKind: "incident" })).toSorted(),
    ).toEqual(["i-1", "i-2"]);

    expect(
      await store.closeByLifecycleEntity({
        markers: ["incident:i-1"],
        artifactTypes: ["incident.incident"],
      }),
    ).toBe(1);
    // Idempotent, and the other type tracking the same marker is untouched.
    expect(
      await store.closeByLifecycleEntity({
        markers: ["incident:i-1"],
        artifactTypes: ["incident.incident"],
      }),
    ).toBe(0);
    expect((await store.getById("other-type"))?.closedAt).toBeNull();
  });

  it("list: applies the read scope and filters before paging, pages without skips", async () => {
    // Same timestamp for several rows: the id breaks the tie.
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
      await insert({ id, key: "sys-1", createdAt: "2026-01-01 00:00:00.123456" });
    }
    await insert({ id: "hidden", automationId: "auto-3", key: "sys-1", createdAt: "2026-02-01 00:00:00" });
    await insert({ id: "closed", key: "sys-1", createdAt: "2026-02-01 00:00:00", closed: true });
    await insert({ id: "other-key", key: "sys-2", createdAt: "2026-02-01 00:00:00" });

    const scope = { kind: "ids", ids: ["auto-1", "auto-2"] } as const;
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const result = await store.list({ scope, key: "sys-1", state: "open", limit: 2, cursor });
      seen.push(...result.items.map((item) => item.id));
      expect(result.items.every((item) => item.automationName === "One")).toBe(true);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    expect(seen).toEqual(["p5", "p4", "p3", "p2", "p1"]);

    const all = await store.list({ scope: { kind: "all", except: [] }, state: "any", limit: 50 });
    expect(all.items.map((item) => item.id)).toContain("hidden");
    expect(all.nextCursor).toBeNull();
  });
});
