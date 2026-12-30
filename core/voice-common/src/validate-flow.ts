import {
  FALLBACK_LOCALE,
  FLOW_LANGUAGE_LABELS,
  FlowGraphSchema,
  type FlowLanguage,
} from "./call-flow";
import {
  outputPortsOf,
  type FlowNodeCatalog,
  type FlowNodeTypeInfo,
  type FlowPort,
} from "./flow-node-type";
import { flowStepName } from "./step-name";
import {
  VOICE_VARIABLE_NAMES,
  extractVariables,
  hasUnbalancedBraces,
  variableLabel,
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
  "hangup-on-misunderstanding",
] as const;
export type FlowIssueCode = (typeof FLOW_ISSUE_CODES)[number];

/** A problem pinned to where it is, so the editor can mark the node and port. */
export interface FlowIssue {
  severity: "error" | "warning";
  code: FlowIssueCode;
  /** What is wrong and what to do, for a person: it names steps as the editor does and never shows an id or a field path. */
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

/** The first cycle that avoids every node that asks the person called, as the ids on it; undefined when there is none. */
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
  ports: FlowPort[];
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

/** Names the steps of a graph for the messages: the same names the cards and the lists show. */
function stepNamer({
  structure,
  catalog,
}: {
  structure: Structure;
  catalog: FlowNodeCatalog;
}): (args: { id: string }) => string {
  const raws = structure.nodes.map((node) => ({
    ...node.raw,
    id: node.id,
    type: node.type,
  }));
  return ({ id }) => {
    const node = raws.find((candidate) => candidate.id === id);
    return node ? flowStepName({ nodes: raws, node, catalog }) : "Unknown step";
  };
}

/** Connection checks: both ends exist, ports are real, outputs lead somewhere, everything is reachable, loops are limited. */
function structuralIssues({
  structure,
  nameOf,
}: {
  structure: Structure;
  nameOf: (args: { id: string }) => string;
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
        message:
          "The plugin of this step is not installed. Install it, or delete the step.",
      });
    }
    if (ids.has(node.id)) {
      issues.push({
        severity: "error",
        code: "duplicate-node-id",
        nodeId: node.id,
        message: `Two steps share one id. Delete ${nameOf({ id: node.id })} and add it again.`,
      });
    }
    ids.add(node.id);
  }
  if (!ids.has(entryNodeId)) {
    issues.push({
      severity: "error",
      code: "missing-entry",
      message:
        "The call has no first step. Open the step the call starts with and make it the first step.",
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
        message: "A connection starts at a step that no longer exists.",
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
        message: `A connection of ${nameOf({ id: source.id })} starts at an answer the step no longer has.`,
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
        message: `${outputName({ node: source, port: edge.port })} of ${nameOf({ id: source.id })} has two next steps. Choose one.`,
      });
    }
    connected.add(key);
    if (!ids.has(edge.to)) {
      issues.push({
        severity: "error",
        code: "edge-target-not-found",
        nodeId: source.id,
        port: edge.port,
        message: `${outputName({ node: source, port: edge.port })} of ${nameOf({ id: source.id })} goes to a step that no longer exists. Choose what happens next.`,
      });
    }
  }

  // Every output leads to a node: ending the call is a Hang up node, never a setting on an output.
  for (const node of nodes) {
    for (const { port, label } of node.ports) {
      if (!connected.has(`${node.id}#${port}`)) {
        issues.push({
          severity: "error",
          code: "unconnected-output",
          nodeId: node.id,
          port,
          message: `"${label}" of ${nameOf({ id: node.id })} has no next step. Choose what happens next, for example Hang up.`,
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
          message: `The call never gets to ${nameOf({ id: node.id })}. Let another step lead to it, or delete it.`,
        });
      }
    }
  }

  // A loop must pass through a node that asks the person called (it has a retry limit).
  const loop = limitlessLoop({ nodes, edges });
  if (loop) {
    issues.push({
      severity: "error",
      code: "loop-without-limit",
      nodeId: loop[0],
      message: `These steps repeat forever: ${loop.map((id) => nameOf({ id })).join(", then ")}. Put a step between them that asks the person called: it stops after a few tries.`,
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
        "The person called can never acknowledge. Let a key or a spoken answer lead to an Acknowledge step.",
    });
  }
  return issues;
}

/**
 * An output whose node type says ending the call there is worth a warning,
 * wired straight to a step that only ends the call (no outputs, records no
 * decision).
 */
function earlyEndIssues({
  structure,
  nameOf,
}: {
  structure: Structure;
  nameOf: (args: { id: string }) => string;
}): FlowIssue[] {
  const byId = new Map(structure.nodes.map((node) => [node.id, node]));
  return structure.nodes.flatMap((node) =>
    node.ports.flatMap(({ port, label, endWarning }): FlowIssue[] => {
      if (!endWarning) return [];
      const edge = structure.edges.find(
        (candidate) => candidate.nodeId === node.id && candidate.port === port,
      );
      const target = edge && byId.get(edge.to);
      if (!target?.info || target.ports.length > 0 || target.info.recordsOutcome)
        return [];
      return [
        {
          severity: "warning",
          code: "hangup-on-misunderstanding",
          nodeId: node.id,
          port,
          message: `"${label}" of ${nameOf({ id: node.id })} hangs up at once, ${endWarning}. Let it lead back to the question instead.`,
        },
      ];
    }),
  );
}

/** A problem a node type's own configuration schema found, with the path from the graph root (`nodes.2.text`). */
export interface FlowConfigIssue {
  nodeId: string;
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

/** An output in words: `"Press 9"`. */
function outputName({
  node,
  port,
}: {
  node: StructuralNode;
  port: string;
}): string {
  return `"${node.ports.find((candidate) => candidate.port === port)?.label ?? "An answer"}"`;
}

/** The generic sentences of the schema library name no field ("Too small: expected number to be >=1"). */
const NAMES_NO_FIELD = /^(Too (small|big)|Invalid|Expected|Unrecognized|Required)/;

/** `timeoutSeconds` -> "timeout seconds". */
function fieldWords({ field }: { field: string }): string {
  return field
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[._-]+/g, " ")
    .toLowerCase();
}

/** A schema problem as a sentence that names the step, and the field when the problem itself does not. Never the path. */
function configMessage({
  step,
  path,
  message,
}: {
  step: string | undefined;
  path: ReadonlyArray<PropertyKey>;
  message: string;
}): string {
  const field = path.findLast(
    (part): part is string => typeof part === "string" && part !== "nodes",
  );
  const where = [
    step,
    field !== undefined && NAMES_NO_FIELD.test(message)
      ? fieldWords({ field })
      : undefined,
  ].filter((part) => part !== undefined);
  const sentence = /[.!?]$/.test(message) ? message : `${message}.`;
  return where.length === 0 ? sentence : `${where.join(", ")}: ${sentence}`;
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
    : /^(Enter|Choose) the (text|instruction)/.test(message)
      ? "missing-english"
      : "node-config";
}

/** Variables and braces of every localized text a node type declares. */
function textIssues({
  structure,
  nameOf,
}: {
  structure: Structure;
  nameOf: (args: { id: string }) => string;
}): FlowIssue[] {
  const issues: FlowIssue[] = [];
  for (const node of structure.nodes) {
    for (const { field, label } of node.info?.textFields ?? []) {
      const texts = node.raw[field];
      if (!isRecord(texts)) continue;
      for (const value of Object.values(texts)) {
        if (typeof value !== "string") continue;
        if (hasUnbalancedBraces({ template: value })) {
          issues.push({
            severity: "error",
            code: "unbalanced-braces",
            nodeId: node.id,
            message: `${nameOf({ id: node.id })}: the ${label} has a value whose braces are not closed. Remove it and insert the value again.`,
          });
        }
        for (const name of extractVariables({ template: value })) {
          if (!VOICE_VARIABLE_NAMES.includes(name)) {
            issues.push({
              severity: "error",
              code: "unknown-variable",
              nodeId: node.id,
              message: `${nameOf({ id: node.id })}: the ${label} uses "${variableLabel({ name })}", which is not a value calls know. Insert one of the values offered with the text.`,
            });
          }
        }
      }
    }
  }
  return issues;
}

const hasText = (value: unknown): boolean =>
  typeof value === "string" && value.trim() !== "";

/** A `voice.say` step only speaks the texts of the source it uses. */
function isUnused({
  node,
  field,
}: {
  node: StructuralNode;
  field: string;
}): boolean {
  // Only a step whose text the assistant can write has an instruction.
  const sourced = node.info?.textFields.some(
    (text) => text.field === "instruction",
  );
  if (!sourced) return false;
  return node.raw.source === "assistant"
    ? field === "text"
    : field === "instruction" || field === "fallback";
}

const isFilledList = (list: unknown) => Array.isArray(list) && list.length > 0;

/**
 * Every text a flow speaks exists in the flow's language, so a call never
 * mixes two languages. A text that is missing in every language is reported
 * by the node's own configuration schema instead. (The code is
 * `missing-english` for historical reasons: it is part of the API.)
 */
function languageIssues({
  structure,
  nameOf,
  language,
}: {
  structure: Structure;
  nameOf: (args: { id: string }) => string;
  language: FlowLanguage;
}): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const report = ({ node, what }: { node: StructuralNode; what: string }) =>
    issues.push({
      severity: "error",
      code: "missing-english",
      nodeId: node.id,
      message: `${nameOf({ id: node.id })}: enter ${what} in ${FLOW_LANGUAGE_LABELS[language]}, the language of this flow.`,
    });
  for (const node of structure.nodes) {
    for (const { field, label } of node.info?.textFields ?? []) {
      const texts = node.raw[field];
      if (!isRecord(texts) || isUnused({ node, field })) continue;
      if (
        Object.values(texts).some((text) => hasText(text)) &&
        !hasText(texts[language])
      )
        report({ node, what: `the ${label}` });
    }
    const intents = node.raw.intents;
    if (!Array.isArray(intents)) continue;
    for (const intent of intents) {
      if (!isRecord(intent) || !isRecord(intent.phrases)) continue;
      const lists = Object.values(intent.phrases);
      if (
        lists.some((list) => isFilledList(list)) &&
        !isFilledList(intent.phrases[language])
      )
        report({
          node,
          what: `what the person can say for "${String(intent.label)}"`,
        });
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
  language = FALLBACK_LOCALE,
}: {
  graph: unknown;
  catalog: FlowNodeCatalog;
  configIssues?: readonly FlowConfigIssue[];
  /** The language the flow is spoken in; every text must exist in it. */
  language?: FlowLanguage;
}): FlowValidation {
  const issues: FlowIssue[] = [];
  const structure = structureOf({ graph, catalog });
  const nameOf = structure
    ? stepNamer({ structure, catalog })
    : () => "Unknown step";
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
        message: configMessage({
          step: nodeId === undefined ? undefined : nameOf({ id: nodeId }),
          path: issue.path,
          message: issue.message,
        }),
        ...(nodeId === undefined ? {} : { nodeId }),
      });
    }
  }
  for (const issue of configIssues) {
    issues.push({
      severity: "error",
      code: codeOfConfigIssue({ path: issue.path, message: issue.message }),
      message: configMessage({
        step: nameOf({ id: issue.nodeId }),
        path: issue.path,
        message: issue.message,
      }),
      nodeId: issue.nodeId,
    });
  }
  // A graph that is not valid yet still has connections worth checking.
  if (structure && structure.nodes.length > 0) {
    issues.push(
      ...structuralIssues({ structure, nameOf }),
      ...textIssues({ structure, nameOf }),
      ...languageIssues({ structure, nameOf, language }),
      ...earlyEndIssues({ structure, nameOf }),
    );
  }
  return finish({ issues });
}

function finish({ issues }: { issues: FlowIssue[] }): FlowValidation {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  return { errors, warnings, valid: errors.length === 0 };
}
