import { FlowGraphSchema } from "./call-flow";
import {
  outputPortsOf,
  type FlowNodeCatalog,
  type FlowNodeTypeInfo,
} from "./flow-node-type";
import {
  VOICE_VARIABLE_NAMES,
  extractVariables,
  hasUnbalancedBraces,
} from "./template";

/** Every problem a flow can have, so the editor and a guard test can cover each. */
export const FLOW_ISSUE_CODES = [
  "schema",
  "node-config",
  "unknown-node-type",
  "duplicate-node-id",
  "missing-entry",
  "edge-source-not-found",
  "edge-port-invalid",
  "duplicate-edge",
  "edge-target-not-found",
  "unconnected-output",
  "unreachable-node",
  "loop-without-limit",
  "no-acknowledge",
  "unknown-variable",
  "unbalanced-braces",
  "missing-fallback",
  "missing-english",
] as const;
export type FlowIssueCode = (typeof FLOW_ISSUE_CODES)[number];

/** A problem pinned to where it is, so the editor can mark the node and port. */
export interface FlowIssue {
  severity: "error" | "warning";
  code: FlowIssueCode;
  message: string;
  nodeId?: string;
  port?: string;
}

export interface FlowValidation {
  errors: FlowIssue[];
  warnings: FlowIssue[];
  /** True when there is no error (warnings are allowed). */
  valid: boolean;
}

function nodeIdAtPath({
  graph,
  path,
}: {
  graph: unknown;
  path: ReadonlyArray<PropertyKey>;
}): string | undefined {
  if (path[0] !== "nodes" || typeof path[1] !== "number") return undefined;
  const nodes = (graph as { nodes?: unknown })?.nodes;
  if (!Array.isArray(nodes)) return undefined;
  const id = (nodes[path[1]] as { id?: unknown } | undefined)?.id;
  return typeof id === "string" ? id : undefined;
}

/** The first cycle that avoids every node that asks the caller, as the ids on it; undefined when there is none. */
function limitlessLoop({
  nodes,
  edges,
}: {
  nodes: ReadonlyArray<StructuralNode>;
  edges: ReadonlyArray<{ nodeId: string; to: string }>;
}): string[] | undefined {
  const free = new Set(
    nodes.filter((node) => !node.asksCaller).map((node) => node.id),
  );
  const next = new Map<string, string[]>();
  for (const edge of edges) {
    if (!free.has(edge.nodeId) || !free.has(edge.to)) continue;
    next.set(edge.nodeId, [...(next.get(edge.nodeId) ?? []), edge.to]);
  }
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  function visit({ id }: { id: string }): string[] | undefined {
    state.set(id, "visiting");
    stack.push(id);
    for (const target of next.get(id) ?? []) {
      if (state.get(target) === "visiting")
        return stack.slice(stack.indexOf(target));
      if (!state.has(target)) {
        const found = visit({ id: target });
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, "done");
    return undefined;
  }
  for (const id of free) {
    if (!state.has(id)) {
      const found = visit({ id });
      if (found) return found;
    }
  }
  return undefined;
}

/** The structure of a graph that is read leniently: enough to check connections of a graph whose configuration is not valid yet. */
interface StructuralNode {
  id: string;
  type: string;
  /** The node type, or undefined when no registered node type has this id. */
  info: FlowNodeTypeInfo | undefined;
  asksCaller: boolean;
  /** The output ports the node's current configuration gives it. */
  ports: Array<{ port: string; label: string }>;
  endPorts: string[];
  /** The decision the node records, when its type records one. */
  outcome: string | undefined;
  raw: Record<string, unknown>;
}
interface Structure {
  nodes: StructuralNode[];
  edges: Array<{ nodeId: string; port: string; to: string }>;
  entryNodeId: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/** Read the nodes, edges and entry of `graph` without insisting on valid configuration; malformed parts are skipped. */
function structureOf({
  graph,
  catalog,
}: {
  graph: unknown;
  catalog: FlowNodeCatalog;
}): Structure | undefined {
  if (!isRecord(graph) || !Array.isArray(graph.nodes)) return undefined;
  const nodes: StructuralNode[] = [];
  for (const raw of graph.nodes) {
    if (
      !isRecord(raw) ||
      typeof raw.id !== "string" ||
      typeof raw.type !== "string"
    )
      continue;
    const info = catalog.get({ type: raw.type });
    const outcomeField = info?.recordsOutcome?.field;
    const outcome = outcomeField === undefined ? undefined : raw[outcomeField];
    nodes.push({
      id: raw.id,
      type: raw.type,
      info,
      asksCaller: info?.asksCaller ?? false,
      ports: info
        ? outputPortsOf({ node: { ...raw, type: raw.type }, catalog })
        : [],
      endPorts: strings(raw.endPorts),
      outcome: typeof outcome === "string" ? outcome : undefined,
      raw,
    });
  }
  const edges = Array.isArray(graph.edges)
    ? graph.edges.flatMap((raw) =>
        isRecord(raw) &&
        isRecord(raw.from) &&
        typeof raw.from.nodeId === "string" &&
        typeof raw.from.port === "string" &&
        typeof raw.to === "string"
          ? [{ nodeId: raw.from.nodeId, port: raw.from.port, to: raw.to }]
          : [],
      )
    : [];
  return {
    nodes,
    edges,
    entryNodeId: typeof graph.entryNodeId === "string" ? graph.entryNodeId : "",
  };
}

/** Connection checks: both ends exist, ports are real, outputs lead somewhere, everything is reachable, loops are limited. */
function structuralIssues({
  structure,
}: {
  structure: Structure;
}): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const { nodes, edges, entryNodeId } = structure;
  const ids = new Set<string>();
  for (const node of nodes) {
    if (!node.info) {
      issues.push({
        severity: "error",
        code: "unknown-node-type",
        nodeId: node.id,
        message: `Node "${node.id}" has the type "${node.type}", which is not installed: delete it, or install the plugin that provides it`,
      });
    }
    if (ids.has(node.id)) {
      issues.push({
        severity: "error",
        code: "duplicate-node-id",
        nodeId: node.id,
        message: `Node id "${node.id}" is used twice`,
      });
    }
    ids.add(node.id);
  }
  if (!ids.has(entryNodeId)) {
    issues.push({
      severity: "error",
      code: "missing-entry",
      message: `The first node "${entryNodeId}" does not exist: choose where the call starts`,
    });
  }

  // Edges: both ends exist, the port is one the node has, one edge per port.
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const connected = new Set<string>();
  for (const edge of edges) {
    const source = byId.get(edge.nodeId);
    if (!source) {
      issues.push({
        severity: "error",
        code: "edge-source-not-found",
        message: `A connection starts at "${edge.nodeId}", which does not exist`,
      });
      continue;
    }
    // A node of an unknown type has no known ports: the unknown type is the one problem reported for it.
    if (!source.info) continue;
    if (!source.ports.some((port) => port.port === edge.port)) {
      issues.push({
        severity: "error",
        code: "edge-port-invalid",
        nodeId: source.id,
        port: edge.port,
        message: `"${source.id}" has no output "${edge.port}"`,
      });
      continue;
    }
    const key = `${edge.nodeId}#${edge.port}`;
    if (connected.has(key)) {
      issues.push({
        severity: "error",
        code: "duplicate-edge",
        nodeId: source.id,
        port: edge.port,
        message: `Output "${edge.port}" of "${source.id}" is connected twice`,
      });
    }
    connected.add(key);
    if (!ids.has(edge.to)) {
      issues.push({
        severity: "error",
        code: "edge-target-not-found",
        nodeId: source.id,
        port: edge.port,
        message: `Output "${edge.port}" of "${source.id}" leads to "${edge.to}", which does not exist`,
      });
    }
  }

  // Every output leads somewhere, or the author chose to end the call there.
  for (const node of nodes) {
    const ends = new Set(node.endPorts);
    for (const { port, label } of node.ports) {
      if (!connected.has(`${node.id}#${port}`) && !ends.has(port)) {
        issues.push({
          severity: "error",
          code: "unconnected-output",
          nodeId: node.id,
          port,
          message: `"${label}" of "${node.id}" is not connected: choose where it goes or hang up there`,
        });
      }
    }
  }

  // Reachability from the first node.
  const reached = new Set<string>();
  const queue = ids.has(entryNodeId) ? [entryNodeId] : [];
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    for (const edge of edges) {
      if (edge.nodeId === id && ids.has(edge.to)) queue.push(edge.to);
    }
  }
  if (ids.has(entryNodeId)) {
    for (const node of nodes) {
      if (!reached.has(node.id)) {
        issues.push({
          severity: "error",
          code: "unreachable-node",
          nodeId: node.id,
          message: `Node "${node.id}" can never be reached: connect it, or delete it`,
        });
      }
    }
  }

  // A loop must pass through a node that asks the caller (it has a retry limit).
  const loop = limitlessLoop({ nodes, edges });
  if (loop) {
    issues.push({
      severity: "error",
      code: "loop-without-limit",
      nodeId: loop[0],
      message: `These nodes loop forever: ${loop.join(" > ")}. Route the loop through a node that asks the caller (a key or listen node), which has a retry limit`,
    });
  }

  if (
    !nodes.some(
      (node) => reached.has(node.id) && node.outcome === "acknowledge",
    )
  ) {
    issues.push({
      severity: "error",
      code: "no-acknowledge",
      message:
        "The caller can never acknowledge: reach an acknowledge action from a key or spoken answer",
    });
  }
  return issues;
}

/** A problem a node type's own configuration schema found, with the path from the graph root (`nodes.2.text`). */
export interface FlowConfigIssue {
  nodeId: string;
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

/** The issue code of a problem in a node's configuration. */
function codeOfConfigIssue({
  path,
  message,
}: {
  path: ReadonlyArray<PropertyKey>;
  message: string;
}): FlowIssueCode {
  return path.at(-1) === "fallback"
    ? "missing-fallback"
    : message.includes("English")
      ? "missing-english"
      : "node-config";
}

/** Variables and braces of every localized text a node type declares. */
function textIssues({ structure }: { structure: Structure }): FlowIssue[] {
  const issues: FlowIssue[] = [];
  for (const node of structure.nodes) {
    for (const { field, label } of node.info?.textFields ?? []) {
      const texts = node.raw[field];
      if (!isRecord(texts)) continue;
      for (const [locale, value] of Object.entries(texts)) {
        if (typeof value !== "string") continue;
        if (hasUnbalancedBraces({ template: value })) {
          issues.push({
            severity: "error",
            code: "unbalanced-braces",
            nodeId: node.id,
            message: `The ${label} (${locale}) has an unclosed {{ }}`,
          });
        }
        for (const name of extractVariables({ template: value })) {
          if (!VOICE_VARIABLE_NAMES.includes(name)) {
            issues.push({
              severity: "error",
              code: "unknown-variable",
              nodeId: node.id,
              message: `The ${label} (${locale}) uses {{${name}}}, which is not a known variable`,
            });
          }
        }
      }
    }
  }
  return issues;
}

/**
 * Check a call flow: structure (zod), connections (every output leads
 * somewhere, or deliberately ends the call), reachability, loops without a
 * retry limit, a reachable acknowledge and the template variables. Pure; what
 * each node type offers (ports, loops, texts) comes from `catalog`, so a node
 * type contributed by a plugin is checked like a built-in one. The editor runs
 * it live and the backend runs it on save.
 *
 * `configIssues` are the problems the node types' own configuration schemas
 * found (the backend parses every node with its type's schema, which cannot
 * travel to the browser, and passes the result in). Every issue names its node
 * (and output port) so the editor can pin it there. Connections are checked
 * even while a text is still missing, so a new node shows all its problems at
 * once.
 */
export function validateCallFlow({
  graph,
  catalog,
  configIssues = [],
}: {
  graph: unknown;
  catalog: FlowNodeCatalog;
  configIssues?: readonly FlowConfigIssue[];
}): FlowValidation {
  const issues: FlowIssue[] = [];
  const structure = structureOf({ graph, catalog });
  const parsed = FlowGraphSchema.safeParse(graph);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const nodeId = nodeIdAtPath({ graph, path: issue.path });
      const code = codeOfConfigIssue({
        path: issue.path,
        message: issue.message,
      });
      issues.push({
        severity: "error",
        code: code === "node-config" ? "schema" : code,
        message: `${issue.path.join(".")}: ${issue.message}`,
        ...(nodeId === undefined ? {} : { nodeId }),
      });
    }
  }
  for (const issue of configIssues) {
    issues.push({
      severity: "error",
      code: codeOfConfigIssue({ path: issue.path, message: issue.message }),
      message: `${issue.path.join(".")}: ${issue.message}`,
      nodeId: issue.nodeId,
    });
  }
  // A graph that is not valid yet still has connections worth checking.
  if (structure && structure.nodes.length > 0) {
    issues.push(
      ...structuralIssues({ structure }),
      ...textIssues({ structure }),
    );
  }
  return finish({ issues });
}

function finish({ issues }: { issues: FlowIssue[] }): FlowValidation {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  return { errors, warnings, valid: errors.length === 0 };
}
