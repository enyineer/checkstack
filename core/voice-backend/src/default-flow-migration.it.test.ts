/**
 * Integration test (real Postgres) of the seeded global default flow: the row
 * installations use comes from SQL, not from `defaultCallFlowGraph()`, so this
 * guards that the two cannot drift, and covers migration
 * `0012_reseed_default_call_flow` (rewrite the seeded graph only when nobody
 * changed it). Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { validateFlowGraph } from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  FlowGraphSchema,
  type FlowGraph,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes/registry";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const JournalSchema = z
  .object({ entries: z.array(z.object({ idx: z.number(), tag: z.string() }).passthrough()) })
  .passthrough();
const journal = JournalSchema.parse(
  JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
);
const MIGRATION_TAG = "0012_reseed_default_call_flow";
const DEFAULT_ID = "default-alert-call";
const migrationIndex = journal.entries.findIndex((entry) => entry.tag === MIGRATION_TAG);
const earlierTags = journal.entries.slice(0, Math.max(migrationIndex, 0)).map((entry) => entry.tag);

/** The seeded graph as the chain up to 0011 leaves it: "press 2 to decline". */
const seededOldGraph: FlowGraph = {
  entryNodeId: "alert",
  nodes: [
    {
      id: "alert",
      type: "voice.keypress",
      prompt: {
        en: "Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to repeat.",
      },
      keys: ["1", "2", "9"],
      timeoutSeconds: 8,
      maxRetries: 2,
    },
    { id: "acknowledge", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged. Thank you." } },
    { id: "decline", type: "voice.action", action: "decline", confirm: { en: "Declined." } },
  ],
  edges: [
    { from: { nodeId: "alert", port: "1" }, to: "acknowledge" },
    { from: { nodeId: "alert", port: "2" }, to: "decline" },
    { from: { nodeId: "alert", port: "9" }, to: "alert" },
    { from: { nodeId: "alert", port: "no-answer" }, to: "alert" },
    { from: { nodeId: "alert", port: "invalid" }, to: "alert" },
  ],
};

const tempFolders: string[] = [];
const databases: TestDb<typeof schema>[] = [];

function folderUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "voice-default-flow-"));
  tempFolders.push(dir);
  cpSync(migrationsFolder, dir, { recursive: true });
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut + 1) }),
  );
  return dir;
}

/**
 * A database migrated up to `startTag` (undefined: empty), changed by
 * `before`, then upgraded through the whole chain.
 */
async function upgraded({
  startTag,
  before,
}: {
  startTag?: string;
  before?: (db: TestDb<typeof schema>) => Promise<void>;
}): Promise<TestDb<typeof schema>> {
  const schemaName = `it_voice_default_${crypto.randomUUID().replaceAll("-", "")}`;
  if (startTag !== undefined) {
    const previous = await withTestDb({ schema, migrationsFolder: folderUpTo(startTag), schemaName });
    databases.push(previous);
    await before?.(previous);
  }
  const current = await withTestDb({ schema, migrationsFolder, schemaName });
  databases.push(current);
  return current;
}

async function defaultRow(db: TestDb<typeof schema>) {
  const { rows } = await db.pool.query<{ graph: unknown; name: string; updated_at: Date }>(
    `SELECT graph, name, updated_at FROM call_flows WHERE id = $1`,
    [DEFAULT_ID],
  );
  const [row] = rows;
  if (!row) throw new Error("the default flow is not seeded");
  return { ...row, graph: FlowGraphSchema.parse(row.graph) };
}

const store = async (db: TestDb<typeof schema>, graph: FlowGraph) => {
  await db.pool.query(`UPDATE call_flows SET graph = $2::jsonb WHERE id = $1`, [
    DEFAULT_ID,
    JSON.stringify(graph),
  ]);
};

/** The row just before the new migration, with `graph` stored; returns it after the upgrade. */
async function upgradeStored(graph: FlowGraph) {
  const previousTag = earlierTags.at(-1);
  let stamp: Date | undefined;
  const db = await upgraded({
    startTag: previousTag,
    before: async (previous) => {
      await store(previous, graph);
      stamp = (await defaultRow(previous)).updated_at;
    },
  });
  return { row: await defaultRow(db), stamp };
}

const withNode = (id: string, change: Record<string, unknown>): FlowGraph => ({
  ...seededOldGraph,
  nodes: seededOldGraph.nodes.map((node) => (node.id === id ? { ...node, ...change } : node)),
});

describe.skipIf(!isIntegrationEnabled())("the seeded default call flow (real Postgres)", () => {
  afterAll(async () => {
    // One schema per database: the upgraded handle drops it, the earlier one only closes its pool.
    const dropped = new Set<string>();
    for (const db of databases.toReversed()) {
      if (dropped.has(db.schema)) await db.pool.end();
      else await db.dispose();
      dropped.add(db.schema);
    }
    for (const dir of tempFolders) rmSync(dir, { recursive: true, force: true });
  });

  it("is defaultCallFlowGraph() on a fresh database, and valid", async () => {
    const { graph } = await defaultRow(await upgraded({}));
    expect(graph).toEqual(defaultCallFlowGraph());
    expect(
      await validateFlowGraph({ graph, nodes: createBuiltInFlowNodeTypeRegistry() }),
    ).toEqual({ errors: [], warnings: [], valid: true });
  });

  it("is defaultCallFlowGraph() after an upgrade that starts at any earlier migration", async () => {
    expect(earlierTags.length).toBeGreaterThan(0);
    for (const startTag of earlierTags) {
      const { graph } = await defaultRow(await upgraded({ startTag }));
      expect({ startTag, graph }).toEqual({ startTag, graph: defaultCallFlowGraph() });
    }
  });

  it("starts from the seeded 'press 2 to decline' graph", async () => {
    const previous = await withTestDb({
      schema,
      migrationsFolder: folderUpTo(earlierTags.at(-1)!),
    });
    databases.push(previous);
    expect((await defaultRow(previous)).graph).toEqual(seededOldGraph);
  });

  it("replaces the seeded graph without marking it as edited", async () => {
    const { row, stamp } = await upgradeStored(seededOldGraph);
    expect(row.graph).toEqual(defaultCallFlowGraph());
    expect(row.updated_at).toEqual(stamp!);
  });

  it("replaces a seeded graph that only gained positions, a config version of 1 or another order on save", async () => {
    const saved: FlowGraph = {
      entryNodeId: "alert",
      nodes: seededOldGraph.nodes
        .map((node, index) => ({ ...node, position: { x: index * 410, y: 0 }, configVersion: 1 }))
        .toReversed(),
      edges: seededOldGraph.edges.toReversed(),
    };
    expect((await upgradeStored(saved)).row.graph).toEqual(defaultCallFlowGraph());
  });

  it.each([
    [
      "a changed prompt",
      withNode("alert", {
        prompt: { en: "Alert on {{system.name}}. Press 1 to acknowledge, press 2 to decline." },
      }),
    ],
    [
      "an added language",
      withNode("alert", {
        prompt: { en: (seededOldGraph.nodes[0]!.prompt as { en: string }).en, de: "Alarm." },
      }),
    ],
    ["a changed confirmation", withNode("decline", { confirm: { en: "Declined. Goodbye." } })],
    ["a changed retry limit", withNode("alert", { maxRetries: 3 })],
    [
      "a rewired key",
      {
        ...seededOldGraph,
        edges: seededOldGraph.edges.map((edge) =>
          edge.from.port === "no-answer" ? { ...edge, to: "decline" } : edge,
        ),
      },
    ],
  ] satisfies Array<[string, FlowGraph]>)("leaves a flow with %s alone", async (_what, graph) => {
    expect((await upgradeStored(graph)).row.graph).toEqual(graph);
  });
});
