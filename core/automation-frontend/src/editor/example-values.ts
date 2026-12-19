import { formatDateTime } from "@checkstack/ui";
import {
  sampleEventPayload,
  type ExampleScopeResult,
  type TriggerInfo,
} from "@checkstack/automation-common";
import type { VariableNode } from "@checkstack/ui";

/**
 * Example values for the variable picker. Real values come from the run the
 * author picked as example data (the latest run by default; the backend
 * redacts them); an automation that never ran, or the "Schema example"
 * choice, gets values built from its triggers' payload schemas and says so.
 */

export interface ExampleValues {
  /** Where the values come from; shown above the picker tree. */
  label: string;
  kind: "last-run" | "run" | "schema";
  trigger: { payload: Record<string, unknown> };
  artifacts: Record<string, unknown>;
}

const MAX_TEXT = 40;

/** Short, single-line display text for an example leaf. */
export function formatExample(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return "null";
  if (typeof value === "string") {
    const text = JSON.stringify(value);
    return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 2)}..."` : text;
  }
  if (typeof value === "object") return Array.isArray(value) ? "[...]" : "{...}";
  return String(value);
}

function segmentsOf(ref: string): string[] {
  return ref
    .replaceAll(/\["([^"]+)"\]/g, ".$1")
    .replaceAll(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
}

function walk({ value, segments }: { value: unknown; segments: string[] }): unknown {
  let current = value;
  for (const segment of segments) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * The example for one variable reference (`trigger.payload.x`,
 * `artifacts.<actionId>.<localName>.field`), or `undefined`. Artifacts are
 * stored per action id as the artifact's data, so the local artifact name
 * segment is skipped.
 */
export function lookupExample({
  ref,
  values,
}: {
  ref: string;
  values: ExampleValues;
}): unknown {
  const segments = segmentsOf(ref);
  const [root, ...rest] = segments;
  if (root === "trigger" && rest[0] === "payload") {
    return walk({ value: values.trigger.payload, segments: rest.slice(1) });
  }
  if (root === "artifact" || root === "artifacts") {
    const [id, , ...fields] = rest;
    if (id === undefined) return undefined;
    return walk({ value: values.artifacts[id], segments: fields });
  }
  return undefined;
}

/** Copy the tree with `example` + `exampleLabel` set on every entry that has one. */
export function attachExamples({
  nodes,
  values,
}: {
  nodes: VariableNode[];
  values: ExampleValues | undefined;
}): VariableNode[] {
  if (!values) return nodes;
  return nodes.map((node) => {
    const example = formatExample(
      lookupExample({ ref: node.templateRef ?? node.path, values }),
    );
    return {
      ...node,
      ...(example === undefined
        ? {}
        : { example, exampleLabel: values.label }),
      children: node.children
        ? attachExamples({ nodes: node.children, values })
        : undefined,
    };
  });
}

/** "from last run at 14:02" */
export function lastRunLabel({ runAt }: { runAt: Date }): string {
  return `from last run at ${formatDateTime(runAt)}`;
}

/** "from run at 14:02" (a run the author picked as example data). */
export function pickedRunLabel({ runAt }: { runAt: Date }): string {
  return `from run at ${formatDateTime(runAt)}`;
}

/** Short suffix shown after an example in `{{` completion: "(last run)". */
export function exampleShortLabel({ values }: { values: ExampleValues }): string {
  switch (values.kind) {
    case "last-run": {
      return "last run";
    }
    case "run": {
      return "picked run";
    }
    case "schema": {
      return "schema example";
    }
  }
}

export const SCHEMA_EXAMPLE_LABEL =
  "built from the trigger's schema (not real data)";

/** Merge the schema samples of every trigger the automation subscribes to. */
export function schemaExamples({
  events,
  triggers,
}: {
  events: readonly string[];
  triggers: readonly TriggerInfo[];
}): ExampleValues | undefined {
  const payload: Record<string, unknown> = {};
  for (const event of new Set(events)) {
    const info = triggers.find((t) => t.qualifiedId === event);
    if (info) Object.assign(payload, sampleEventPayload(info.payloadSchema));
  }
  if (Object.keys(payload).length === 0) return undefined;
  return { label: SCHEMA_EXAMPLE_LABEL, kind: "schema", trigger: { payload }, artifacts: {} };
}

/** Choose real values from the picked or last run, else schema samples. */
export function resolveExampleValues({
  result,
  events,
  triggers,
}: {
  result: ExampleScopeResult | undefined;
  events: readonly string[];
  triggers: readonly TriggerInfo[];
}): ExampleValues | undefined {
  if ((result?.source === "last-run" || result?.source === "run") && result.runAt) {
    const picked = result.source === "run";
    return {
      label: picked
        ? pickedRunLabel({ runAt: result.runAt })
        : lastRunLabel({ runAt: result.runAt }),
      kind: picked ? "run" : "last-run",
      trigger: { payload: result.trigger.payload },
      artifacts: result.artifacts,
    };
  }
  return schemaExamples({ events, triggers });
}
