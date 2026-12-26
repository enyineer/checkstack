/**
 * Integration test (real Postgres) of migration `0008_hangup_nodes_for_end_ports`
 * on an ALREADY-POPULATED database (migrated to 0007 first): every stored flow's
 * `endPorts` become edges to one shared `voice.hangup` node, and the field is
 * gone. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const JournalSchema = z
  .object({
    entries: z.array(
      z.object({ idx: z.number(), tag: z.string() }).passthrough(),
    ),
  })
  .passthrough();
const journal = JournalSchema.parse(
  JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  ),
);
const PREVIOUS_TAG = "0007_qualify_flow_node_types";
const MIGRATION_TAG = "0008_hangup_nodes_for_end_ports";

function folderUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "voice-hangup-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (cut === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify(
      { ...journal, entries: journal.entries.slice(0, cut + 1) },
      null,
      2,
    ),
  );
  return dir;
}

const GraphSchema = z.object({
  entryNodeId: z.string(),
  nodes: z.array(z.looseObject({ id: z.string(), type: z.string() })),
  edges: z.array(
    z.object({
      from: z.object({ nodeId: z.string(), port: z.string() }),
      to: z.string(),
    }),
  ),
});

const flowWithEnds = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.keypress",
      keys: ["1"],
      position: { x: 0, y: 10 },
      endPorts: ["no-answer", "invalid"],
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
      position: { x: 340, y: 10 },
      endPorts: ["done"],
    },
  ],
  edges: [{ from: { nodeId: "ask", port: "1" }, to: "ack" }],
};
const flowWithoutEnds = {
  entryNodeId: "a",
  nodes: [
    { id: "a", type: "voice.say", text: { en: "Hi" } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [{ from: { nodeId: "a", port: "next" }, to: "bye" }],
};
// A port that is both an end port and connected keeps its edge; the id "hangup" is taken; no positions.
const flowEdgeCases = {
  entryNodeId: "a",
  nodes: [
    { id: "a", type: "voice.say", endPorts: ["next"] },
    { id: "hangup", type: "voice.say", endPorts: ["next"] },
  ],
  edges: [{ from: { nodeId: "hangup", port: "next" }, to: "a" }],
};

describe.skipIf(!isIntegrationEnabled())(
  `migration ${MIGRATION_TAG} (real Postgres)`,
  () => {
    let previous: TestDb<typeof schema>;
    let current: TestDb<typeof schema>;
    let partialFolder: string;
    let upToFolder: string | undefined;
    let currentFolder: string | undefined;
    const schemaName = `it_voice_hangup_${crypto.randomUUID().replaceAll("-", "")}`;

    beforeAll(async () => {
      expect(journal.entries.map((entry) => entry.tag)).toContain(
        MIGRATION_TAG,
      );
      partialFolder = folderUpTo(PREVIOUS_TAG);
      previous = await withTestDb({
        schema,
        migrationsFolder: partialFolder,
        schemaName,
      });
      for (const [id, graph] of [
        ["ends", flowWithEnds],
        ["plain", flowWithoutEnds],
        ["edge-cases", flowEdgeCases],
      ] as const) {
        await previous.pool.query(
          `INSERT INTO call_flows (id, name, graph) VALUES ($1, $1, $2::jsonb)`,
          [id, JSON.stringify(graph)],
        );
      }
      // Up to THIS migration only: later ones (0009 folds the outcome cards' tails) rewrite these flows.
      currentFolder = folderUpTo(MIGRATION_TAG);
      current = await withTestDb({
        schema,
        migrationsFolder: currentFolder,
        schemaName,
      });
    });

    afterAll(async () => {
      await current?.dispose();
      await previous?.pool.end();
      if (partialFolder)
        rmSync(partialFolder, { recursive: true, force: true });
      if (upToFolder) rmSync(upToFolder, { recursive: true, force: true });
      if (currentFolder)
        rmSync(currentFolder, { recursive: true, force: true });
    });

    async function graphOf(id: string) {
      const { rows } = await current.pool.query<{ graph: unknown }>(
        `SELECT graph FROM call_flows WHERE id = $1`,
        [id],
      );
      return GraphSchema.parse(rows[0]?.graph);
    }

    it("turns every end port into an edge to one shared hang up node and drops endPorts", async () => {
      const graph = await graphOf("ends");
      expect(graph.nodes.map((node) => node.id)).toEqual([
        "ask",
        "ack",
        "hangup",
      ]);
      expect(graph.nodes.some((node) => "endPorts" in node)).toBe(false);
      const hangup = graph.nodes.find((node) => node.id === "hangup");
      expect(hangup).toMatchObject({
        type: "voice.hangup",
        position: { x: 750, y: 0 },
      });
      expect(graph.edges).toEqual([
        { from: { nodeId: "ask", port: "1" }, to: "ack" },
        { from: { nodeId: "ask", port: "no-answer" }, to: "hangup" },
        { from: { nodeId: "ask", port: "invalid" }, to: "hangup" },
        { from: { nodeId: "ack", port: "done" }, to: "hangup" },
      ]);
    });

    it("leaves a flow without end ports exactly as it was", async () => {
      expect(await graphOf("plain")).toEqual(flowWithoutEnds);
    });

    it("keeps an existing edge, picks a free id and leaves a position out when no node has one", async () => {
      const graph = await graphOf("edge-cases");
      expect(graph.nodes.map((node) => node.id)).toEqual([
        "a",
        "hangup",
        "hangup-2",
      ]);
      expect(graph.nodes.find((node) => node.id === "hangup-2")).toEqual({
        id: "hangup-2",
        type: "voice.hangup",
      });
      expect(graph.edges).toEqual([
        { from: { nodeId: "hangup", port: "next" }, to: "a" },
        { from: { nodeId: "a", port: "next" }, to: "hangup-2" },
      ]);
    });

    it("is idempotent: running the statement again changes nothing", async () => {
      const before = await current.pool.query(
        `SELECT id, graph FROM call_flows ORDER BY id`,
      );
      const sql = readFileSync(
        join(migrationsFolder, `${MIGRATION_TAG}.sql`),
        "utf8",
      );
      await current.pool.query(sql);
      const after = await current.pool.query(
        `SELECT id, graph FROM call_flows ORDER BY id`,
      );
      expect(after.rows).toEqual(before.rows);
    });
  },
);
