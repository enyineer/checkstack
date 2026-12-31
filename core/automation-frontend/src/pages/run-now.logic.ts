import {
  ENTITY_REF_META_KEY,
  RUN_SUBJECT_KINDS,
  deriveTriggerId,
  type Trigger,
} from "@checkstack/automation-common";
import { humanizeKey } from "@checkstack/ui";
import { TARGET_DIMENSION_ORDER, idsOf } from "../editor/outcomes.logic";

/**
 * Pure rules of the "Run now" dialog: the event it starts from, the fields of
 * its form, and reading what was written by hand.
 */

interface JsonSchemaNode {
  type?: string | string[];
  title?: string;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
  enum?: unknown[];
  default?: unknown;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  [ENTITY_REF_META_KEY]?: string;
}

type EventPayload = Record<string, unknown>;

/** The id a trigger runs under; YAML and GitOps may leave it out. */
export function triggerKey(trigger: Trigger): string {
  return trigger.id ?? deriveTriggerId(trigger.event);
}

/** The node itself, or the first variant that is not "nothing". */
function concrete(node: JsonSchemaNode): JsonSchemaNode {
  const variant = node.anyOf?.find((v) => v.type !== "null") ?? node.oneOf?.[0];
  return variant ? { ...concrete(variant), title: node.title ?? variant.title } : node;
}

function typeOf(node: JsonSchemaNode): string | undefined {
  return Array.isArray(node.type) ? node.type.find((t) => t !== "null") : node.type;
}

const FIELD_KIND_OF_TYPE = new Map<string, "text" | "number" | "yes-no">([
  ["string", "text"],
  ["number", "number"],
  ["integer", "number"],
  ["boolean", "yes-no"],
]);

/** Whether the node is, or holds, the id of something in Checkstack. */
function holdsEntityRef(node: JsonSchemaNode | undefined): boolean {
  if (!node) return false;
  if (node[ENTITY_REF_META_KEY] !== undefined) return true;
  return [
    node.items,
    ...Object.values(node.properties ?? {}),
    ...(node.anyOf ?? []),
    ...(node.oneOf ?? []),
  ].some((child) => holdsEntityRef(child));
}

/**
 * An example event from a trigger's schema: every REQUIRED field, and every
 * field that says which system (or other thing) the event is about, even when
 * the schema calls it optional. Without those a run is about nothing.
 */
export function samplePayloadFromSchema(schema: unknown): EventPayload {
  const value = sampleValue(schema as JsonSchemaNode | undefined);
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as EventPayload)
    : {};
}

function sampleValue(raw: JsonSchemaNode | undefined): unknown {
  if (!raw) return null;
  if (raw.default !== undefined) return raw.default;
  const node = concrete(raw);
  if (node.default !== undefined) return node.default;
  if (node.enum && node.enum.length > 0) return node.enum[0];
  switch (typeOf(node)) {
    case "object": {
      const out: EventPayload = {};
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        if (node.required?.includes(key) || holdsEntityRef(child)) out[key] = sampleValue(child);
      }
      return out;
    }
    case "array": {
      return [];
    }
    case "string": {
      return "";
    }
    case "number":
    case "integer": {
      return 0;
    }
    case "boolean": {
      return false;
    }
    default: {
      return null;
    }
  }
}

/** The parts an outcome fills in itself; nobody is asked for them. */
function outcomeParts(trigger: Trigger): EventPayload {
  return {
    outcome: { id: trigger.event, params: trigger.config ?? {} },
    target: {
      matchedBy: TARGET_DIMENSION_ORDER.filter(
        (dimension) => idsOf({ selection: trigger.target, dimension }).length > 0,
      ),
    },
  };
}

/**
 * The event a trigger's form starts from: that of its latest run (a real
 * one), else an example from the schema. For an outcome, what it watches for
 * is filled in, and a single system it names is picked already.
 */
export function initialRunNowPayload({
  trigger,
  recentRuns,
  payloadSchema,
  isOutcome,
}: {
  trigger: Trigger;
  recentRuns: ReadonlyArray<{ triggerId: string; triggerPayload: EventPayload }>;
  payloadSchema: unknown;
  isOutcome: boolean;
}): { payload: EventPayload; source: "last-run" | "schema" } {
  const last = recentRuns.find((run) => run.triggerId === triggerKey(trigger));
  if (last && Object.keys(last.triggerPayload).length > 0) {
    return { payload: last.triggerPayload, source: "last-run" };
  }
  let payload = samplePayloadFromSchema(payloadSchema);
  if (isOutcome) payload = { ...payload, ...outcomeParts(trigger) };
  const [only, ...others] = trigger.target?.systems ?? [];
  const system = runNowFields(payloadSchema).find((field) => field.kind === "system");
  if (only !== undefined && others.length === 0 && system) {
    payload = setAt({ payload, path: system.path, value: system.many ? [only] : only });
  }
  return { payload, source: "schema" };
}

// ─── The form ─────────────────────────────────────────────────────────────

export type RunNowField = {
  path: string[];
  label: string;
  required: boolean;
} & (
  | { kind: "system"; many: boolean }
  | { kind: "choice"; options: Array<{ value: string; label: string }> }
  | { kind: "text" | "number" | "yes-no" }
);

/** Where the systems of the event are written, at most two levels down. */
function findSystemField({
  node,
  path,
  required,
}: {
  node: JsonSchemaNode;
  path: string[];
  required: boolean;
}): RunNowField | undefined {
  const own = concrete(node);
  const label = "Which system is this about?";
  if (own[ENTITY_REF_META_KEY] === RUN_SUBJECT_KINDS.system) {
    return { kind: "system", many: false, path, label, required };
  }
  if (own.items && concrete(own.items)[ENTITY_REF_META_KEY] === RUN_SUBJECT_KINDS.system) {
    return { kind: "system", many: true, path, label, required };
  }
  if (path.length >= 2) return undefined;
  for (const [key, child] of Object.entries(own.properties ?? {})) {
    const found = findSystemField({
      node: child,
      path: [...path, key],
      required: own.required?.includes(key) ?? false,
    });
    if (found) return found;
  }
  return undefined;
}

/**
 * The questions the form asks: which system it is about, then every plain
 * value of the event. Lists and nested parts stay in the written event.
 */
export function runNowFields(schema: unknown): RunNowField[] {
  const root = schema as JsonSchemaNode | undefined;
  if (!root?.properties) return [];
  const system = findSystemField({ node: root, path: [], required: true });
  const fields: RunNowField[] = system ? [system] : [];
  for (const [key, raw] of Object.entries(root.properties)) {
    if (system?.path.length === 1 && system.path[0] === key) continue;
    const node = concrete(raw);
    const base = {
      path: [key],
      label: node.title ?? humanizeKey(key),
      required: root.required?.includes(key) ?? false,
    };
    const choices = node.enum?.filter((value): value is string => typeof value === "string");
    if (choices && choices.length > 0) {
      fields.push({
        ...base,
        kind: "choice",
        options: choices.map((value) => ({ value, label: humanizeKey(value) })),
      });
      continue;
    }
    const kind = FIELD_KIND_OF_TYPE.get(typeOf(node) ?? "");
    if (kind) fields.push({ ...base, kind });
  }
  return fields;
}

export function valueAt({
  payload,
  path,
}: {
  payload: EventPayload;
  path: readonly string[];
}): unknown {
  let current: unknown = payload;
  for (const key of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as EventPayload)[key];
  }
  return current;
}

/** A copy with `value` at `path`; `undefined` takes the field out. */
export function setAt({
  payload,
  path,
  value,
}: {
  payload: EventPayload;
  path: readonly string[];
  value: unknown;
}): EventPayload {
  const [key, ...rest] = path;
  if (key === undefined) return payload;
  if (rest.length === 0) {
    const { [key]: _old, ...others } = payload;
    return value === undefined ? others : { ...payload, [key]: value };
  }
  const child = payload[key];
  const inner =
    child !== null && typeof child === "object" && !Array.isArray(child)
      ? (child as EventPayload)
      : {};
  return { ...payload, [key]: setAt({ payload: inner, path: rest, value }) };
}

/**
 * How a trigger reads in the list: its name, and what tells it apart from
 * another one of the same kind. A number only when nothing else does.
 */
export function triggerOptions({
  triggers,
  nameOf,
  detailOf,
}: {
  triggers: readonly Trigger[];
  nameOf: (event: string) => string;
  /** The names of the systems it watches, or its card's summary. */
  detailOf: (trigger: Trigger) => string | undefined;
}): Array<{ value: string; label: string }> {
  const texts = triggers.map((trigger) => {
    const detail = detailOf(trigger);
    return detail ? `${nameOf(trigger.event)}, ${detail}` : nameOf(trigger.event);
  });
  return triggers.map((trigger, index) => {
    const text = texts[index]!;
    const twins = texts.filter((other) => other === text).length;
    const position = texts.slice(0, index + 1).filter((other) => other === text).length;
    return {
      value: triggerKey(trigger),
      label: twins > 1 ? `${text} (${position} of ${twins})` : text,
    };
  });
}

/** Parse the event written by hand; it must be an object. */
export function parseRunNowPayload(
  text: string,
): { ok: true; payload: EventPayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "This must be a JSON object, in curly brackets." };
  }
  return { ok: true, payload: parsed as EventPayload };
}
