/**
 * Integration test (real Postgres): the arguments of a proposal are gone once it
 * is closed, and the upgrade removes the ones older versions left behind. Gated
 * behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import {
  createAiToolCallStore,
  PROPOSAL_RESULT_TTL_MS,
  PROPOSAL_TTL_MS,
  type AiToolCallStore,
} from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

let testDb: TestDb<typeof schema>;
let store: AiToolCallStore;

describe.skipIf(!isIntegrationEnabled())("ai tool call store (shared Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    store = createAiToolCallStore({ db: testDb.db });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE ai_tool_calls, ai_conversations CASCADE");
  });

  const propose = async (now?: Date) => {
    const { row } = await store.createProposal({
      principal: { kind: "user", id: "u1" },
      transport: "chat",
      toolName: "demo.mutate",
      effect: "mutate",
      argsHash: "h",
      proposedPayload: "sealed",
      ...(now ? { now } : {}),
    });
    return row.id;
  };
  const read = async (id: string) => {
    const row = await store.getProposal(id);
    if (!row) throw new Error("no row");
    return row;
  };
  const applier = { kind: "user", id: "u1" } as const;

  it("drops the arguments when the proposal is used, once", async () => {
    const rowId = await propose();
    const used = await Promise.all([
      store.consumeProposal({ rowId, applier }),
      store.consumeProposal({ rowId, applier }),
    ]);
    expect(used.filter(Boolean)).toHaveLength(1);
    expect(await read(rowId)).toMatchObject({ status: "applied", proposedPayload: null });
  });

  it("records a failed call as failed", async () => {
    const rowId = await propose();
    await store.consumeProposal({ rowId, applier });
    await store.finishProposal({ rowId, outcome: { ok: false, error: "no answer" } });
    expect(await read(rowId)).toMatchObject({ status: "failed", error: "no answer" });
  });

  it("drops the arguments of an expired proposal, and leaves an open one alone", async () => {
    const old = await propose(new Date(Date.now() - PROPOSAL_TTL_MS - 1000));
    const open = await propose();
    await store.expireStaleProposals();
    expect(await read(old)).toMatchObject({ status: "expired", proposedPayload: null });
    expect(await read(open)).toMatchObject({ status: "proposed", proposedPayload: "sealed" });
  });

  it("forgets the result an hour after it was shown, and keeps the summary", async () => {
    const age = PROPOSAL_RESULT_TTL_MS + PROPOSAL_TTL_MS + 60_000;
    const proposedAt = new Date(Date.now() - age);
    const rowId = await propose(proposedAt);
    await store.consumeProposal({ rowId, applier, now: new Date(proposedAt.getTime() + 1000) });
    await store.finishProposal({
      rowId,
      outcome: { ok: true, resultSnapshot: { summary: "Did it", result: { body: "x" } } },
    });
    await store.expireStaleProposals();
    expect((await read(rowId)).resultSnapshot).toEqual({ summary: "Did it" });
  });

  it("the upgrade clears what older versions kept, on a filled database", async () => {
    const applied = await propose();
    const open = await propose();
    await testDb.pool.query(
      `UPDATE ai_tool_calls SET status = 'applied', proposed_payload = '{"value":"old"}' WHERE id = $1`,
      [applied],
    );
    const { rows } = await testDb.pool.query(
      "INSERT INTO ai_conversations (id, user_id, integration_id) VALUES ('conv', 'u1', 'c1') RETURNING id",
    );
    const cleared = [
      "automation_propose",
      "automation_testStep",
      "automation_update",
      "healthcheck_propose",
      "healthcheck_testNow",
      "healthcheck_update",
      "secrets_setSecret",
    ];
    const message = (toolName: string) =>
      JSON.stringify([
        { role: "assistant", content: [{ type: "tool-call", toolName, input: { value: "old" } }] },
      ]);
    for (const toolName of cleared.concat("catalog_createSystem")) {
      await testDb.pool.query(
        "INSERT INTO ai_messages (id, conversation_id, role, content, model_messages) VALUES (gen_random_uuid()::text, $1, 'assistant', $2, $3)",
        [rows[0].id, JSON.stringify({ text: toolName }), message(toolName)],
      );
    }

    for (const file of ["0014_clear_closed_proposals.sql", "0015_clear_draft_tool_calls.sql"]) {
      const sql = readFileSync(resolve(migrationsFolder, file), "utf8");
      for (const statement of sql.split("--> statement-breakpoint")) {
        await testDb.pool.query(statement);
      }
    }

    expect((await read(applied)).proposedPayload).toBeNull();
    expect((await read(open)).proposedPayload).toBe("sealed");
    const kept = await testDb.pool.query(
      "SELECT content->>'text' AS text, model_messages IS NULL AS cleared FROM ai_messages ORDER BY 1",
    );
    expect(kept.rows).toEqual([
      ...cleared.slice(0, 3).map((text) => ({ text, cleared: true })),
      { text: "catalog_createSystem", cleared: false },
      ...cleared.slice(3).map((text) => ({ text, cleared: true })),
    ]);
  });
});
