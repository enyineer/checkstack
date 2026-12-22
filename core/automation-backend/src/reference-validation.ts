/**
 * Save-time check of every value an automation READS: `{{ ... }}` templates and
 * the bare expressions of conditions, filters and loops.
 *
 * The template engine resolves a name that does not exist to "nothing", so a
 * typo (`var.summary`, `trigger.title`, `trigger.payload.id`) saves, runs and
 * quietly renders an empty title or never passes its condition. Two outcomes:
 *
 * - `errors`: the name can never resolve, whatever triggers the run (an unknown
 *   root, a field `trigger` / `subject` / `health` does not have, a variable no
 *   step sets, `repeat` outside a loop, a template that does not parse). These
 *   refuse the save.
 * - `warnings`: the field is not in the payload any of the automation's triggers
 *   DECLARES. A plugin may deliver more than it declares, so the author is told
 *   and decides.
 *
 * Artifact references are checked by `validateArtifactWiring`
 * (validate-definition.ts). Code and secret fields are never rendered and so are
 * not looked at (`renderedConfigEntries`, the rule the dispatcher uses).
 */
import {
  parseCondition,
  parseTemplate,
  type Expr,
} from "@checkstack/template-engine";
import {
  HEALTH_STATE_FIELDS,
  SUBJECT_SCOPE_ROOT,
  type ActionInput,
  type AutomationDefinition,
  type ConditionInput,
} from "@checkstack/automation-common";
import { extractErrorMessage } from "@checkstack/common";
import type { ActionRegistry } from "./action-registry";
import type { TriggerRegistry } from "./trigger-registry";
import { renderedConfigEntries } from "./dispatch/render";
import { REMOVED_ALIAS } from "./migration/trigger-event-id-alias";
import type { DefinitionIssue } from "./validate-definition";

type Path = ReadonlyArray<string | number>;

export interface ReferenceIssues {
  errors: DefinitionIssue[];
  warnings: DefinitionIssue[];
}

/** What a reference may resolve against at one place of the definition. */
interface Scope {
  insideRepeat: boolean;
  /** Payload schemas a run (or a waited-for event) can carry; `undefined` = unknown. */
  payloads: ReadonlyArray<Record<string, unknown>> | undefined;
}

/** A statically known path: `trigger.payload["system-id"]` -> root + segments. */
interface Reference {
  root: string;
  segments: string[];
}

const SECRET_REFERENCE = /\$\{\{[^{}]*\}\}/g;

const TRIGGER_FIELDS = ["id", "event", "payload", "actor"];
const ACTOR_FIELDS = ["type", "id", "name"];
const SUBJECT_FIELDS = ["systems", "system", "environment"];
const REPEAT_FIELDS = ["index", "item"];
/** Checked elsewhere, or keyed by ids only known at run time. */
const UNCHECKED_ROOTS = new Set(["artifacts", "now", "state", "outcomes"]);
const ROOTS = [
  "trigger",
  "variables",
  "artifacts",
  SUBJECT_SCOPE_ROOT,
  "health",
  "repeat",
  "now",
];

/** The usual wrong roots and what the author meant. */
const ROOT_HINTS: Record<string, string> = {
  var: "variables",
  vars: "variables",
  variable: "variables",
  artifact: "artifacts",
  payload: "trigger.payload",
  event: "trigger.event",
  actor: "trigger.actor",
  system: "subject.system",
};

/** Every statically known reference of an expression. */
export function expressionReferences(expression: Expr): Reference[] {
  const found: Reference[] = [];
  /** The path of a member chain, or `undefined` when it does not start at a name. */
  const chain = (node: Expr): { ref: Reference; open: boolean } | undefined => {
    if (node.kind === "identifier") {
      return { ref: { root: node.name, segments: [] }, open: false };
    }
    if (node.kind === "member" || node.kind === "index") {
      const base = chain(node.object);
      if (node.kind === "index" && node.index.kind !== "literal") visit(node.index);
      if (!base) {
        visit(node.object);
        return undefined;
      }
      if (base.open) return base;
      if (node.kind === "member") {
        base.ref.segments.push(node.property);
        return base;
      }
      if (node.index.kind === "literal") {
        base.ref.segments.push(String(node.index.value));
        return base;
      }
      // A computed key: what follows it is only known at run time.
      return { ref: base.ref, open: true };
    }
    return undefined;
  };
  const visit = (node: Expr): void => {
    switch (node.kind) {
      case "literal": {
        return;
      }
      case "identifier":
      case "member":
      case "index": {
        const reference = chain(node);
        if (reference) found.push(reference.ref);
        return;
      }
      case "ternary": {
        visit(node.condition);
        visit(node.consequent);
        visit(node.alternate);
        return;
      }
      case "binary": {
        visit(node.left);
        visit(node.right);
        return;
      }
      case "unary": {
        visit(node.operand);
        return;
      }
      case "pipe": {
        visit(node.value);
        for (const arg of node.args) visit(arg);
      }
    }
  };
  visit(expression);
  return found;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a JSON Schema declares `segments`; `open` when it does not say. */
export function schemaDeclares({
  schema,
  segments,
}: {
  schema: unknown;
  segments: readonly string[];
}): "yes" | "no" | "open" {
  const [head, ...rest] = segments;
  if (head === undefined) return "yes";
  if (!isRecord(schema) || Object.keys(schema).length === 0) return "open";
  if ("$ref" in schema) return "open";
  const branches = [schema.anyOf, schema.oneOf, schema.allOf]
    .filter((list) => Array.isArray(list))
    .flat();
  if (branches.length > 0) {
    const verdicts = new Set(
      branches.map((branch) => schemaDeclares({ schema: branch, segments })),
    );
    if (verdicts.has("yes")) return "yes";
    return verdicts.has("open") ? "open" : "no";
  }
  const types = [schema.type].flat().filter((type) => type !== undefined);
  if (types.includes("array")) {
    if (head === "length") return rest.length === 0 ? "yes" : "no";
    return /^\d+$/.test(head)
      ? schemaDeclares({ schema: schema.items ?? {}, segments: rest })
      : "no";
  }
  if (isRecord(schema.properties) && head in schema.properties) {
    return schemaDeclares({ schema: schema.properties[head], segments: rest });
  }
  if (isRecord(schema.additionalProperties)) {
    return schemaDeclares({ schema: schema.additionalProperties, segments: rest });
  }
  if (isRecord(schema.properties)) {
    return schema.additionalProperties === true ? "open" : "no";
  }
  if (types.includes("object") || types.length === 0) return "open";
  return types.includes("string") && head === "length" && rest.length === 0 ? "yes" : "no";
}

const NOTHING = "so this always reads as empty";

function oneOf(names: readonly string[]): string {
  return names.join(", ");
}

const error = (message: string) => ({ severity: "errors" as const, message });

/** The problem with one reference, or `undefined` when it can resolve. */
function referenceProblem({
  reference: { root, segments },
  scope,
  variables,
}: {
  reference: Reference;
  scope: Scope;
  variables: ReadonlySet<string>;
}): { severity: "errors" | "warnings"; message: string } | undefined {
  const [first, second] = segments;
  if (UNCHECKED_ROOTS.has(root)) return undefined;
  switch (root) {
    case "trigger": {
      if (first === undefined) return undefined;
      if (!TRIGGER_FIELDS.includes(first)) {
        // `trigger.eventId` has its own message (trigger-event-id-alias.ts).
        if (`${root}.${first}` === REMOVED_ALIAS) return undefined;
        const inPayload = scope.payloads?.some(
          (schema) => schemaDeclares({ schema, segments: [first] }) === "yes",
        );
        return error(
          `"trigger.${first}" does not exist, ${NOTHING}. ` +
            (inPayload
              ? `Use trigger.payload.${segments.join(".")}.`
              : `"trigger" has ${oneOf(TRIGGER_FIELDS)}; the event's own fields are under trigger.payload.`),
        );
      }
      if (first === "actor" && second !== undefined && !ACTOR_FIELDS.includes(second)) {
        return error(
          `"trigger.actor.${second}" does not exist, ${NOTHING}. "trigger.actor" has ${oneOf(ACTOR_FIELDS)}.`,
        );
      }
      if (first !== "payload" || second === undefined || !scope.payloads) return undefined;
      const field = segments.slice(1);
      const verdicts = scope.payloads.map((schema) =>
        schemaDeclares({ schema, segments: field }),
      );
      if (verdicts.length === 0 || verdicts.some((verdict) => verdict !== "no")) {
        return undefined;
      }
      const known = [
        ...new Set(
          scope.payloads.flatMap((schema) =>
            isRecord(schema.properties) ? Object.keys(schema.properties) : [],
          ),
        ),
      ];
      return {
        severity: "warnings",
        message:
          `No trigger of this automation declares "trigger.payload.${field.join(".")}", so this probably reads as empty.` +
          (known.length > 0 ? ` Declared fields: ${oneOf(known)}.` : ""),
      };
    }
    case "variables": {
      return first === undefined || variables.has(first)
        ? undefined
        : error(
            `No step sets the variable "${first}", ${NOTHING}. Add a variables step, or fix the name` +
              (variables.size > 0 ? ` (set here: ${oneOf([...variables])}).` : "."),
          );
    }
    case SUBJECT_SCOPE_ROOT: {
      return first === undefined || SUBJECT_FIELDS.includes(first)
        ? undefined
        : error(
            `"${root}.${first}" does not exist, ${NOTHING}. "${root}" has ${oneOf(SUBJECT_FIELDS)}.`,
          );
    }
    case "health": {
      if (first === undefined || first === "systems") return undefined;
      if (first !== "system") {
        return error(
          `"health.${first}" does not exist, ${NOTHING}. Use health.system for the system the run is about, or health.systems["<id>"].`,
        );
      }
      return second === undefined || HEALTH_STATE_FIELDS.includes(second)
        ? undefined
        : error(
            `"health.system.${second}" does not exist, ${NOTHING}. It has ${oneOf(HEALTH_STATE_FIELDS)}.`,
          );
    }
    case "repeat": {
      if (!scope.insideRepeat) {
        return error(`"repeat" exists only inside a repeat step, ${NOTHING} here.`);
      }
      return first === undefined || REPEAT_FIELDS.includes(first)
        ? undefined
        : error(
            `"repeat.${first}" does not exist, ${NOTHING}. "repeat" has ${oneOf(REPEAT_FIELDS)}.`,
          );
    }
    default: {
      const hint = Object.hasOwn(ROOT_HINTS, root) ? ROOT_HINTS[root] : undefined;
      return error(
        `"${root}" does not exist in an automation, ${NOTHING}. ` +
          (hint
            ? `Use ${[hint, ...segments].join(".")}.`
            : `Available: ${oneOf(ROOTS)}. Put a fixed text in quotes.`),
      );
    }
  }
}

/** Names every `variables` step of the tree sets. */
function declaredVariables(actions: readonly ActionInput[]): Set<string> {
  const names = new Set<string>();
  for (const action of actions) {
    if ("variables" in action) {
      for (const name of Object.keys(action.variables)) names.add(name);
    }
    for (const child of childLists(action)) {
      for (const name of declaredVariables(child)) names.add(name);
    }
  }
  return names;
}

/** Events any `wait_for_trigger` step of the tree waits for. */
function waitedEvents(actions: readonly ActionInput[]): string[] {
  return actions.flatMap((action) => [
    ...("wait_for_trigger" in action ? [action.wait_for_trigger.event] : []),
    ...childLists(action).flatMap((child) => waitedEvents(child)),
  ]);
}

function childLists(action: ActionInput): ActionInput[][] {
  if ("choose" in action) {
    return [...action.choose.map((branch) => branch.sequence), action.else ?? []];
  }
  if ("parallel" in action) return [action.parallel];
  if ("repeat" in action) return [action.repeat.sequence];
  if ("sequence" in action) return [action.sequence];
  return [];
}

export function collectReferenceIssues({
  definition,
  triggerRegistry,
  actionRegistry,
}: {
  definition: AutomationDefinition;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
  actionRegistry: Pick<ActionRegistry, "getAction">;
}): ReferenceIssues {
  const result: ReferenceIssues = { errors: [], warnings: [] };
  const variables = declaredVariables(definition.actions);

  /** `undefined` when a trigger is not registered here: nothing can be said. */
  const payloadsOf = (events: readonly string[]): Scope["payloads"] => {
    const schemas = events.map((event) => triggerRegistry.getTrigger(event)?.payloadJsonSchema);
    return schemas.every((schema) => schema !== undefined) ? schemas : undefined;
  };
  // A resumed wait_for_trigger replaces `trigger.payload` with the event it
  // waited for, so its fields are readable by the steps after it.
  const runScope: Scope = {
    insideRepeat: false,
    payloads: payloadsOf([
      ...definition.triggers.map((trigger) => trigger.event),
      ...waitedEvents(definition.actions),
    ]),
  };

  const report = ({ references, scope, path }: { references: Reference[]; scope: Scope; path: Path }) => {
    const seen = new Set<string>();
    for (const reference of references) {
      const problem = referenceProblem({ reference, scope, variables });
      if (!problem || seen.has(problem.message)) continue;
      seen.add(problem.message);
      result[problem.severity].push({ path: [...path], message: problem.message });
    }
  };
  const expression = ({ source, scope, path }: { source: string; scope: Scope; path: Path }) => {
    try {
      report({ references: expressionReferences(parseCondition(source).root), scope, path });
    } catch (error) {
      result.errors.push({
        path: [...path],
        message: `This expression cannot be read: ${extractErrorMessage(error)}`,
      });
    }
  };
  const template = ({ source, scope, path }: { source: string; scope: Scope; path: Path }) => {
    // `${{ secrets.NAME }}` is the secret syntax, checked by the secret rules.
    const rendered = source.replaceAll(SECRET_REFERENCE, "");
    if (!rendered.includes("{{")) return;
    try {
      const references = parseTemplate(rendered).nodes.flatMap((node) =>
        node.kind === "expression" ? expressionReferences(node.expression) : [],
      );
      report({ references, scope, path });
    } catch (error) {
      result.errors.push({
        path: [...path],
        message: `This template cannot be read: ${extractErrorMessage(error)}`,
      });
    }
  };
  /** Every string of a rendered value, however deep. */
  const templates = ({ value, scope, path }: { value: unknown; scope: Scope; path: Path }): void => {
    if (typeof value === "string") template({ source: value, scope, path });
    else if (Array.isArray(value)) {
      for (const [index, item] of value.entries()) {
        templates({ value: item, scope, path: [...path, index] });
      }
    } else if (isRecord(value)) {
      for (const [key, item] of Object.entries(value)) {
        templates({ value: item, scope, path: [...path, key] });
      }
    }
  };
  const condition = ({ node, scope, path }: { node: ConditionInput; scope: Scope; path: Path }): void => {
    if (typeof node === "string") {
      expression({ source: node, scope, path });
    } else if ("and" in node) {
      for (const [index, child] of node.and.entries()) {
        condition({ node: child, scope, path: [...path, "and", index] });
      }
    } else if ("or" in node) {
      for (const [index, child] of node.or.entries()) {
        condition({ node: child, scope, path: [...path, "or", index] });
      }
    } else if ("not" in node) {
      condition({ node: node.not, scope, path: [...path, "not"] });
    } else if ("numeric_state" in node && typeof node.numeric_state.value === "string") {
      expression({
        source: node.numeric_state.value,
        scope,
        path: [...path, "numeric_state", "value"],
      });
    }
  };

  const walk = ({ actions, scope, path }: { actions: readonly ActionInput[]; scope: Scope; path: Path }): void => {
    for (const [index, action] of actions.entries()) {
      const at = [...path, index];
      if ("action" in action) {
        const jsonSchema = actionRegistry.getAction(action.action)?.configJsonSchema;
        for (const { key, value } of renderedConfigEntries({ config: action.config, jsonSchema })) {
          templates({ value, scope, path: [...at, "config", key] });
        }
      } else if ("choose" in action) {
        for (const [branchIndex, branch] of action.choose.entries()) {
          condition({ node: branch.when, scope, path: [...at, "choose", branchIndex, "when"] });
          walk({ actions: branch.sequence, scope, path: [...at, "choose", branchIndex, "sequence"] });
        }
        if (action.else) walk({ actions: action.else, scope, path: [...at, "else"] });
      } else if ("parallel" in action) {
        walk({ actions: action.parallel, scope, path: [...at, "parallel"] });
      } else if ("sequence" in action) {
        walk({ actions: action.sequence, scope, path: [...at, "sequence"] });
      } else if ("repeat" in action) {
        const { repeat } = action;
        const inside = { ...scope, insideRepeat: true };
        if ("for_each" in repeat) {
          expression({ source: repeat.for_each, scope, path: [...at, "repeat", "for_each"] });
        }
        if ("while" in repeat) {
          expression({ source: repeat.while, scope: inside, path: [...at, "repeat", "while"] });
        }
        if ("until" in repeat) {
          expression({ source: repeat.until, scope: inside, path: [...at, "repeat", "until"] });
        }
        walk({ actions: repeat.sequence, scope: inside, path: [...at, "repeat", "sequence"] });
      } else if ("condition" in action) {
        condition({ node: action.condition, scope, path: [...at, "condition"] });
      } else if ("wait_until" in action) {
        condition({
          node: action.wait_until.condition,
          scope,
          path: [...at, "wait_until", "condition"],
        });
      } else if ("wait_for_trigger" in action) {
        const { event, filter, context_key } = action.wait_for_trigger;
        if (filter !== undefined) {
          // Evaluated against the AWAITED event, before the run resumes.
          expression({
            source: filter,
            scope: { insideRepeat: false, payloads: payloadsOf([event]) },
            path: [...at, "wait_for_trigger", "filter"],
          });
        }
        if (context_key !== undefined) {
          template({ source: context_key, scope, path: [...at, "wait_for_trigger", "context_key"] });
        }
      } else if ("variables" in action) {
        templates({ value: action.variables, scope, path: [...at, "variables"] });
      } else if ("delay" in action) {
        if ("template" in action.delay) {
          template({ source: action.delay.template, scope, path: [...at, "delay", "template"] });
        }
      } else if ("set_subject" in action) {
        templates({ value: action.set_subject, scope, path: [...at, "set_subject"] });
      } else if ("find_artifact" in action && action.find_artifact.key !== undefined) {
        template({ source: action.find_artifact.key, scope, path: [...at, "find_artifact", "key"] });
      }
    }
  };

  for (const [index, trigger] of definition.triggers.entries()) {
    const scope: Scope = { insideRepeat: false, payloads: payloadsOf([trigger.event]) };
    if (trigger.filter !== undefined) {
      expression({ source: trigger.filter, scope, path: ["triggers", index, "filter"] });
    }
    if (trigger.window?.partitionBy !== undefined) {
      expression({
        source: trigger.window.partitionBy,
        scope,
        path: ["triggers", index, "window", "partitionBy"],
      });
    }
  }
  for (const [index, node] of definition.conditions.entries()) {
    condition({ node, scope: runScope, path: ["conditions", index] });
  }
  walk({ actions: definition.actions, scope: runScope, path: ["actions"] });
  return result;
}
