/**
 * Integration test (real Postgres) of migration `0009_outcome_cards_terminal` on
 * an ALREADY-POPULATED database (migrated to 0008 first): an outcome card has no
 * `done` output any more, so what followed it (Say cards, a Hang up card) is
 * folded into its confirmation text where that is exact, and the tail is dropped
 * where it is not. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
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
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const JournalSchema = z
  .object({ entries: z.array(z.object({ idx: z.number(), tag: z.string() }).passthrough()) })
  .passthrough();
const journal = JournalSchema.parse(
  JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
);
const PREVIOUS_TAG = "0008_hangup_nodes_for_end_ports";
const MIGRATION_TAG = "0009_outcome_cards_terminal";

function folderUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "voice-outcome-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (cut === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut + 1) }, null, 2),
  );
  return dir;
}

const GraphSchema = z.object({
  entryNodeId: z.string(),
  nodes: z.array(z.looseObject({ id: z.string(), type: z.string() })),
  edges: z.array(z.object({ from: z.object({ nodeId: z.string(), port: z.string() }), to: z.string() })),
});

const edge = (nodeId: string, port: string, to: string) => ({ from: { nodeId, port }, to });
const ask = { id: "ask", type: "voice.keypress", keys: ["1", "2"], prompt: { en: "Press." } };

// done -> Say -> Say -> Hang up (only reached from here): everything folds, in two languages.
const foldable = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged.", de: "Bestaetigt." } },
    { id: "thanks", type: "voice.say", source: "fixed", text: { en: "Thank you." } },
    { id: "also", type: "voice.say", source: "fixed", text: { en: "Stay safe.", de: "Bleib sicher." } },
    { id: "bye", type: "voice.hangup", text: { en: "Goodbye.", de: "Tschuess." } },
    { id: "decline", type: "voice.action", action: "decline", confirm: { en: "Declined." } },
  ],
  edges: [
    edge("ask", "1", "ack"),
    edge("ask", "2", "decline"),
    edge("ask", "no-answer", "bye2"),
    edge("ask", "invalid", "ask"),
    edge("ack", "done", "thanks"),
    edge("thanks", "next", "also"),
    edge("also", "next", "bye"),
    edge("decline", "done", "bye2"),
  ],
};
foldable.nodes.push({ id: "bye2", type: "voice.hangup" } as never);

// done -> Hang up that other outputs also lead to: the shared card stays.
const sharedHangup = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged." } },
    { id: "bye", type: "voice.hangup", text: { en: "Goodbye." } },
  ],
  edges: [
    edge("ask", "1", "ack"),
    edge("ask", "2", "bye"),
    edge("ask", "no-answer", "bye"),
    edge("ask", "invalid", "bye"),
    edge("ack", "done", "bye"),
  ],
};

// done -> a question: cannot be folded; the tail is dropped, the decision stays.
const inexact = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged." } },
    { id: "more", type: "voice.keypress", keys: ["1"], prompt: { en: "Anything else?" } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    edge("ask", "1", "ack"),
    edge("ask", "2", "bye"),
    edge("ask", "no-answer", "bye"),
    edge("ask", "invalid", "bye"),
    edge("ack", "done", "more"),
    edge("more", "1", "bye"),
    edge("more", "no-answer", "bye"),
    edge("more", "invalid", "bye"),
  ],
};

// A Say that two outputs lead to is not folded (it would change the other path).
const sharedSay = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged." } },
    { id: "note", type: "voice.say", source: "fixed", text: { en: "Noted." } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    edge("ask", "1", "ack"),
    edge("ask", "2", "note"),
    edge("ask", "no-answer", "bye"),
    edge("ask", "invalid", "bye"),
    edge("ack", "done", "note"),
    edge("note", "next", "bye"),
  ],
};

// An assistant-written Say is not fixed text: not folded.
const assistantSay = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge" },
    { id: "wrap", type: "voice.say", source: "assistant", text: {}, instruction: { en: "Wrap up." }, fallback: { en: "Done." } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    edge("ask", "1", "ack"),
    edge("ask", "2", "bye"),
    edge("ask", "no-answer", "bye"),
    edge("ask", "invalid", "bye"),
    edge("ack", "done", "wrap"),
    edge("wrap", "next", "bye"),
  ],
};

const alreadyTerminal = {
  entryNodeId: "ask",
  nodes: [
    ask,
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Acknowledged." } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [edge("ask", "1", "ack"), edge("ask", "2", "bye"), edge("ask", "no-answer", "bye"), edge("ask", "invalid", "bye")],
};

describe.skipIf(!isIntegrationEnabled())(`migration ${MIGRATION_TAG} (real Postgres)`, () => {
  let previous: TestDb<typeof schema>;
  let current: TestDb<typeof schema>;
  let partialFolder: string;
  const schemaName = `it_voice_outcome_${crypto.randomUUID().replaceAll("-", "")}`;

  beforeAll(async () => {
    expect(journal.entries.map((entry) => entry.tag)).toContain(MIGRATION_TAG);
    partialFolder = folderUpTo(PREVIOUS_TAG);
    previous = await withTestDb({ schema, migrationsFolder: partialFolder, schemaName });
    for (const [id, graph] of [
      ["foldable", foldable],
      ["shared-hangup", sharedHangup],
      ["inexact", inexact],
      ["shared-say", sharedSay],
      ["assistant-say", assistantSay],
      ["terminal", alreadyTerminal],
    ] as const) {
      await previous.pool.query(
        `INSERT INTO call_flows (id, name, graph) VALUES ($1, $1, $2::jsonb)`,
        [id, JSON.stringify(graph)],
      );
    }
    current = await withTestDb({ schema, migrationsFolder, schemaName });
  });

  afterAll(async () => {
    await current?.dispose();
    await previous?.pool.end();
    if (partialFolder) rmSync(partialFolder, { recursive: true, force: true });
  });

  async function graphOf(id: string) {
    const { rows } = await current.pool.query<{ graph: unknown }>(
      `SELECT graph FROM call_flows WHERE id = $1`,
      [id],
    );
    return GraphSchema.parse(rows[0]?.graph);
  }
  const node = (graph: z.infer<typeof GraphSchema>, id: string) =>
    graph.nodes.find((candidate) => candidate.id === id);
  const noDoneEdges = (graph: z.infer<typeof GraphSchema>) =>
    graph.edges.every((e) => e.from.port !== "done");

  it("folds done -> Say -> Say -> Hang up exactly into the confirmation, per language, and removes the folded cards", async () => {
    const graph = await graphOf("foldable");
    expect(node(graph, "ack")).toMatchObject({
      confirm: {
        en: "Acknowledged. Thank you. Stay safe. Goodbye.",
        // A part without German speaks its English text, as a missing language does at call time.
        de: "Bestaetigt. Thank you. Bleib sicher. Tschuess.",
      },
    });
    expect(node(graph, "thanks")).toBeUndefined();
    expect(node(graph, "also")).toBeUndefined();
    expect(node(graph, "bye")).toBeUndefined();
    expect(noDoneEdges(graph)).toBe(true);
  });

  it("keeps the confirmation of a card that led straight to a Hang up another output also uses", async () => {
    const graph = await graphOf("foldable");
    expect(node(graph, "decline")).toMatchObject({ confirm: { en: "Declined." } });
    // bye2 is the target of "no-answer" too: it stays.
    expect(node(graph, "bye2")).toBeDefined();
    expect(graph.edges).toContainEqual(edge("ask", "no-answer", "bye2"));
  });

  it("appends a shared Hang up's text but keeps the card for the other outputs", async () => {
    const graph = await graphOf("shared-hangup");
    expect(node(graph, "ack")).toMatchObject({ confirm: { en: "Acknowledged. Goodbye." } });
    expect(node(graph, "bye")).toBeDefined();
    expect(noDoneEdges(graph)).toBe(true);
    expect(graph.edges).toHaveLength(4);
  });

  it("drops a tail that is not fixed text or is shared, leaving the decision and its own words", async () => {
    const inexactGraph = await graphOf("inexact");
    expect(node(inexactGraph, "ack")).toMatchObject({ action: "acknowledge", confirm: { en: "Acknowledged." } });
    expect(noDoneEdges(inexactGraph)).toBe(true);
    const shared = await graphOf("shared-say");
    expect(node(shared, "ack")).toMatchObject({ confirm: { en: "Acknowledged." } });
    expect(node(shared, "note")).toBeDefined();
    expect(shared.edges).toContainEqual(edge("ask", "2", "note"));
    expect(noDoneEdges(shared)).toBe(true);
    const assistant = await graphOf("assistant-say");
    expect(node(assistant, "ack")).not.toHaveProperty("confirm");
    expect(node(assistant, "wrap")).toBeDefined();
    expect(noDoneEdges(assistant)).toBe(true);
  });

  it("leaves a flow whose cards already end the call exactly as it was", async () => {
    expect(await graphOf("terminal")).toEqual(alreadyTerminal);
  });

  it("is idempotent: running the statement again changes nothing", async () => {
    const before = await current.pool.query(`SELECT id, graph FROM call_flows ORDER BY id`);
    await current.pool.query(readFileSync(join(migrationsFolder, `${MIGRATION_TAG}.sql`), "utf8"));
    const after = await current.pool.query(`SELECT id, graph FROM call_flows ORDER BY id`);
    expect(after.rows).toEqual(before.rows);
  });
});
