import {
  validateCallFlow,
  type FlowConfigIssue,
  type FlowGraph,
  type FlowLanguage,
  type FlowValidation,
} from "@checkstack/voice-common";
import { parseNodeConfig } from "./flow-config";
import { flowNodeCatalogOf, type FlowNodeRegistry } from "./flow-node";

/**
 * Check a call flow against the installed node types: every node's
 * configuration is parsed with its type's schema (migrating an older one) and
 * its own `validate`, then the shared structure checks run (ports, connections,
 * reachability, loops, a reachable acknowledge, template variables). A node
 * whose type is not installed is reported, never silently dropped.
 */
export async function validateFlowGraph({
  graph,
  nodes,
  language,
}: {
  graph: FlowGraph;
  nodes: FlowNodeRegistry;
  /** The flow's language (default English): every text must exist in it. */
  language?: FlowLanguage;
}): Promise<FlowValidation> {
  const configIssues: FlowConfigIssue[] = [];
  await Promise.all(
    graph.nodes.map(async (node, index) => {
      const definition = nodes.get(node.type);
      if (!definition) return;
      const parsed = await parseNodeConfig({ definition, node });
      if (!parsed.ok) {
        for (const problem of parsed.problems) {
          configIssues.push({
            nodeId: node.id,
            path: ["nodes", index, ...problem.path],
            message: problem.message,
          });
        }
        return;
      }
      for (const issue of definition.validate({ config: parsed.config })) {
        configIssues.push({
          nodeId: node.id,
          path: ["nodes", index, ...(issue.path ?? [])],
          message: issue.message,
        });
      }
    }),
  );
  // Promise.all finishes in any order: keep the issues in node order.
  const order = new Map(graph.nodes.map((node, index) => [node.id, index]));
  configIssues.sort(
    (a, b) => (order.get(a.nodeId) ?? 0) - (order.get(b.nodeId) ?? 0),
  );
  return validateCallFlow({
    graph,
    catalog: flowNodeCatalogOf({ nodes }),
    configIssues,
    language,
  });
}
