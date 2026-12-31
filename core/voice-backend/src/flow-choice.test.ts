import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { validateFlowGraph } from "@checkstack/voice-backend-api";
import { defaultCallFlowGraph, type FlowGraph } from "@checkstack/voice-common";
import { chooseFlow, type FlowCandidate } from "./flow-choice";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

const graph = (text: string): FlowGraph => ({
  entryNodeId: "g",
  nodes: [
    {
      id: "g",
      type: "voice.keypress",
      prompt: { en: text },
      keys: ["1"],
      timeoutSeconds: 5,
      maxRetries: 0,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
    },
  ],
  edges: [
    { from: { nodeId: "g", port: "1" }, to: "ack" },
    { from: { nodeId: "g", port: "no-answer" }, to: "g" },
    { from: { nodeId: "g", port: "invalid" }, to: "g" },
  ],
});
const flow = (
  id: string,
  teamId: string | null,
  isDefault: boolean,
): FlowCandidate => ({
  id,
  teamId,
  isDefault,
  language: "en",
  graph: graph(id),
});

describe("chooseFlow", () => {
  const flows = [
    flow("global", null, true),
    flow("teamA", "a", true),
    flow("teamA-extra", "a", false),
    flow("teamB-extra", "b", false),
  ];

  it("prefers the requested flow (an escalation step's flow)", () => {
    expect(
      chooseFlow({ flows, requestedFlowId: "teamA-extra", teamId: "a" }),
    ).toMatchObject({
      id: "teamA-extra",
      source: "requested",
    });
  });

  it("then the team default, then the global default", () => {
    expect(chooseFlow({ flows, teamId: "a" })).toMatchObject({
      id: "teamA",
      source: "team-default",
    });
    expect(chooseFlow({ flows, teamId: "b" })).toMatchObject({
      id: "global",
      source: "global-default",
    });
    expect(chooseFlow({ flows })).toMatchObject({
      id: "global",
      source: "global-default",
    });
  });

  it("ignores a requested flow that no longer exists", () => {
    expect(chooseFlow({ flows, requestedFlowId: "gone", teamId: "a" }).id).toBe(
      "teamA",
    );
  });

  it("never treats another team's default as the global default", () => {
    expect(
      chooseFlow({ flows: [flow("teamA", "a", true)], teamId: "b" }).source,
    ).toBe("built-in");
  });

  it("falls back to the built-in default text when no default exists", async () => {
    const chosen = chooseFlow({ flows: [] });
    expect(chosen).toEqual({
      id: null,
      graph: defaultCallFlowGraph(),
      language: "en",
      source: "built-in",
    });
    expect(
      (await validateFlowGraph({ graph: chosen.graph, nodes })).valid,
    ).toBe(true);
  });
});

describe("seeded default flow", () => {
  it("the migration re-seeds the built-in default graph (with its node types qualified by the later migration)", async () => {
    const sql = readFileSync(
      new URL("../drizzle/0003_keen_lake.sql", import.meta.url),
      "utf8",
    );
    const match = /SET "graph" = '(\{.*\})'::jsonb/s.exec(sql);
    expect(match).not.toBeNull();
    const seeded: FlowGraph = JSON.parse(match![1]!.replaceAll("''", "'"));
    // Migration 0003 predates qualified node type ids (0007), end ports (0008)
    // and the terminal outcome cards (0009), which rewrite stored flows: this
    // only pins what was seeded. The built-in default has since changed.
    expect(seeded.nodes.map((node) => node.id)).toEqual([
      "alert",
      "acknowledge",
      "decline",
    ]);
  });
});
