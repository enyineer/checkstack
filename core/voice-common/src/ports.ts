import type { FlowEdge } from "./call-flow";

/**
 * Output ports are the named exits of a node. What ports a node has is
 * declared by its node type as data (`PortDeclaration`, see `flow-node-type.ts`)
 * and derived from the node's configuration by `resolvePorts` /
 * `outputPortsOf`: the single source of truth the interpreter, the validator
 * and both editors use, so a node can never offer a port one of them does not
 * know. The port names of the built-in node types are in `voice-nodes.ts`.
 */

/** A stable id for an edge (one edge per output port): what canvases key on. */
export function edgeKey({ edge }: { edge: FlowEdge }): string {
  return `${edge.from.nodeId}#${edge.from.port}`;
}
