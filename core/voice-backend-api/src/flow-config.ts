import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import {
  NODE_ENVELOPE_KEYS,
  configOf,
  type FlowGraph,
  type FlowNode,
} from "@checkstack/voice-common";
import type { FlowNodeRegistry, FlowNodeTypeDefinition } from "./flow-node";

/** One problem of a node's configuration, with the path inside it. */
export interface NodeConfigProblem {
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

export type ParsedNodeConfig =
  { ok: true; config: unknown } | { ok: false; problems: NodeConfigProblem[] };

/**
 * A node's configuration as its node type understands it: the stored fields,
 * migrated from the version the node was saved at (`configVersion`, absent: 1)
 * to the node type's current version, then validated and defaulted by its
 * schema. The problems carry paths inside the configuration.
 */
export async function parseNodeConfig({
  definition,
  node,
}: {
  definition: FlowNodeTypeDefinition;
  node: Readonly<FlowNode>;
}): Promise<ParsedNodeConfig> {
  const version = node.configVersion ?? 1;
  if (version > definition.config.version) {
    return {
      ok: false,
      problems: [
        {
          path: [],
          message: `This node was saved with a newer version (${version}) of its type than the installed one (${definition.config.version})`,
        },
      ],
    };
  }
  try {
    const config = await definition.config.parse({
      version,
      data: configOf({ node }),
    });
    return { ok: true, config };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        ok: false,
        problems: error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      };
    }
    return {
      ok: false,
      problems: [{ path: [], message: extractErrorMessage(error) }],
    };
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Store every node with its configuration migrated to the node type's current
 * version and validated/defaulted by its schema (the node keeps its id, type,
 * position and end ports; `configVersion` is written only when above 1). A node
 * whose type is not installed, or whose configuration does not parse, is kept
 * exactly as it is: this never loses data, it only moves it forward.
 */
export async function normalizeFlowGraph({
  graph,
  nodes,
}: {
  graph: FlowGraph;
  nodes: FlowNodeRegistry;
}): Promise<FlowGraph> {
  const normalized = await Promise.all(
    graph.nodes.map(async (node): Promise<FlowNode> => {
      const definition = nodes.get(node.type);
      if (!definition) return node;
      const parsed = await parseNodeConfig({ definition, node });
      if (!parsed.ok || !isRecord(parsed.config)) return node;
      const envelope = Object.fromEntries(
        Object.entries(node).filter(
          ([key]) =>
            NODE_ENVELOPE_KEYS.includes(key) && key !== "configVersion",
        ),
      );
      const version = definition.config.version;
      return {
        ...envelope,
        ...parsed.config,
        ...(version > 1 ? { configVersion: version } : {}),
      } as FlowNode;
    }),
  );
  return { ...graph, nodes: normalized };
}
