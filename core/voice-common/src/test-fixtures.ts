import type { FlowLanguage } from "./call-flow";
import type { FlowEdge, FlowGraph, FlowNode } from "./call-flow";
import {
  configOf,
  createFlowNodeCatalog,
  type FlowNodeCatalog,
} from "./flow-node-type";
import {
  validateCallFlow,
  type FlowConfigIssue,
  type FlowValidation,
} from "./validate-flow";
import {
  VOICE_NODE_CONFIG_SCHEMAS,
  VOICE_NODE_TYPES,
  builtInFlowNodeTypeInfos,
  type VoiceNodeTypeName,
} from "./voice-nodes";

/** Small builders for flow graphs in tests (not exported from the package). */

/** The catalog of the built-in node types. */
export const builtInCatalog = (): FlowNodeCatalog =>
  createFlowNodeCatalog({ types: builtInFlowNodeTypeInfos() });

/**
 * Validate a flow of built-in nodes the way the backend does: every node's
 * configuration is parsed with its type's schema and the problems are passed to
 * the shared validator.
 */
export function validateBuiltIn({
  graph,
  language,
}: {
  graph: unknown;
  language?: FlowLanguage;
}): FlowValidation {
  const nodes = (graph as { nodes?: unknown })?.nodes;
  const configIssues: FlowConfigIssue[] = [];
  if (Array.isArray(nodes)) {
    for (const [index, raw] of nodes.entries()) {
      const node = raw as FlowNode;
      const name = (Object.keys(VOICE_NODE_TYPES) as VoiceNodeTypeName[]).find(
        (key) => VOICE_NODE_TYPES[key] === node?.type,
      );
      if (!name) continue;
      const result = VOICE_NODE_CONFIG_SCHEMAS[name].safeParse(
        configOf({ node }),
      );
      if (result.success) continue;
      for (const issue of result.error.issues) {
        configIssues.push({
          nodeId: node.id,
          path: ["nodes", index, ...issue.path],
          message: issue.message,
        });
      }
    }
  }
  return validateCallFlow({
    graph,
    catalog: builtInCatalog(),
    configIssues,
    language,
  });
}

export function graphOf({
  entry,
  nodes,
  edges = [],
}: {
  entry?: string;
  nodes: FlowNode[];
  edges?: Array<[from: string, port: string, to: string]>;
}): FlowGraph {
  return {
    entryNodeId: entry ?? nodes[0]!.id,
    nodes,
    edges: edges.map(([nodeId, port, to]): FlowEdge => ({
      from: { nodeId, port },
      to,
    })),
  };
}

export const ack = (id = "ack"): FlowNode => ({
  id,
  type: VOICE_NODE_TYPES.action,
  action: "acknowledge",
  confirm: { en: "Acknowledged." },
});

export const decline = (id = "decline"): FlowNode => ({
  id,
  type: VOICE_NODE_TYPES.action,
  action: "decline",
});

export const keypress = (
  overrides: Record<string, unknown> = {},
): FlowNode => ({
  id: "ask",
  type: VOICE_NODE_TYPES.keypress,
  prompt: { en: "Press 1." },
  keys: ["1"],
  timeoutSeconds: 5,
  maxRetries: 1,
  ...overrides,
});

export const listen = (overrides: Record<string, unknown> = {}): FlowNode => ({
  id: "hear",
  type: VOICE_NODE_TYPES.listen,
  prompt: { en: "Can you take it?" },
  timeoutSeconds: 8,
  maxSeconds: 6,
  mode: "keywords",
  keys: ["1"],
  intents: [
    { id: "yes", label: "Yes", phrases: { en: ["yes", "I'm on it"] } },
    { id: "no", label: "No", phrases: { en: ["no", "not now"] } },
  ],
  maxRetries: 1,
  ...overrides,
});

export const say = (
  id: string,
  text: string,
  overrides: Record<string, unknown> = {},
): FlowNode => ({
  id,
  type: VOICE_NODE_TYPES.say,
  source: "fixed",
  text: { en: text },
  ...overrides,
});

export const hangup = (id = "bye", text?: string): FlowNode => ({
  id,
  type: VOICE_NODE_TYPES.hangup,
  ...(text ? { text: { en: text } } : {}),
});
