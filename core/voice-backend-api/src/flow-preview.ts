import {
  SAMPLE_VARIABLES,
  outputPortsOf,
  type CallFlow,
  type CompiledCallFlow,
  type CompiledFlowNode,
  type ScriptLine,
  type ScriptOutput,
  flowStepName,
} from "@checkstack/voice-common";
import { compileCallFlow } from "./flow-compile";
import { flowNodeCatalogOf, type FlowNodeRegistry } from "./flow-node";

/** Nodes in flow order: the entry first, then breadth-first along the outputs, then any unreached node. */
export function flowOrder({
  flow,
}: {
  flow: Pick<CompiledCallFlow, "entryNodeId" | "nodes">;
}): CompiledFlowNode[] {
  const byId = new Map(flow.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const ordered: CompiledFlowNode[] = [];
  const queue = [flow.entryNodeId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    ordered.push(node);
    for (const target of Object.values(node.routes)) queue.push(target);
  }
  return [...ordered, ...flow.nodes.filter((node) => !seen.has(node.id))];
}

/**
 * A readable script of the whole call, rendered with sample values: one line
 * per node (what its node type says it does) and where each output goes.
 * A node that is not complete yet (a missing text, an uninstalled type) shows as
 * a line saying so instead of failing the whole preview.
 */
export async function previewCallScript({
  flow,
  locale,
  variables = SAMPLE_VARIABLES,
  nodes,
}: {
  flow: Pick<CallFlow, "id" | "graph">;
  locale: string;
  variables?: Record<string, string>;
  nodes: FlowNodeRegistry;
}): Promise<ScriptLine[]> {
  const compiled = await compileCallFlow({
    flow,
    locale,
    variables,
    nodes,
    onInvalid: "placeholder",
  });
  const catalog = flowNodeCatalogOf({ nodes });
  const graphNodes = new Map(flow.graph.nodes.map((node) => [node.id, node]));
  // Say where an output leads with the step's name ("Hang up"), as the editor does; never its id.
  const nameOfNode = ({ id }: { id: string }): string => {
    const target = graphNodes.get(id);
    return target
      ? flowStepName({ nodes: flow.graph.nodes, node: target, locale, catalog })
      : "an unknown step";
  };
  return flowOrder({ flow: compiled }).map((node): ScriptLine => {
    const source = graphNodes.get(node.id);
    const outputs = (
      source ? outputPortsOf({ node: source, catalog }) : []
    ).map((port): ScriptOutput => {
      const target = node.routes[port.port];
      return {
        port: port.port,
        label: port.label,
        goesTo:
          target === undefined
            ? "has no next step yet"
            : target === node.id
              ? "repeats this step"
              : `goes to ${nameOfNode({ id: target })}`,
      };
    });
    const line =
      typeof node.invalid === "string"
        ? { kind: "Not complete yet", text: node.invalid }
        : nodes.get(node.type)?.describe({ node });
    return {
      stepId: node.id,
      kind: line?.kind ?? "Does",
      text: line?.text ?? "",
      ...(line?.fallback ? { fallback: true } : {}),
      ...(line?.spoken ? { spoken: true } : {}),
      ...(outputs.length > 0 ? { outputs } : {}),
    };
  });
}
