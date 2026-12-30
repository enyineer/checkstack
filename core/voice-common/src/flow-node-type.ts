import { pluginIconSchema, type PluginIcon } from "@checkstack/common";
import { z } from "zod";
import {
  FlowNodeTypeIdSchema,
  NODE_ENVELOPE_KEYS,
  PortSchema,
  type FlowNode,
} from "./call-flow";

/**
 * What the platform knows about a flow node type WITHOUT running any of its
 * code: the shape the editor, the validator and the preview work from. The
 * backend builds one per registered node type (see `flowNodeTypeInfoOf` in
 * `@checkstack/voice-backend-api`) and serves them through `listFlowNodeTypes`,
 * so the flow editor renders any node type, built in or contributed by a
 * plugin, from this data alone.
 */

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

/**
 * One group of output ports of a node type, declared as DATA so the backend
 * validator and the frontend editor derive the very same ports from a node's
 * configuration (a function could not travel to the browser):
 *
 * - `fixed`: one port that is always there.
 * - `list`: one port per item of the array field `field` of the node's
 *   configuration. `port` and `label` are templates: `{item}` is a string
 *   item, `{name}` is the `name` property of an object item
 *   (`{ port: "intent:{id}", label: "Says: {label}" }`).
 *
 * Declarations are listed in the order the editors show the ports.
 */
export type PortDeclaration<TLabel = string> =
  | {
      source: "fixed";
      port: string;
      label: TLabel;
      kind?: string;
      endWarning?: EndWarning;
    }
  | {
      source: "list";
      field: string;
      port: string;
      label: TLabel;
      kind?: string;
    };

/**
 * Ending the call straight from this port is worth a warning: `consequence`
 * finishes the sentence '"Label" of Step hangs up at once, ...'. `unless`
 * switches the warning off for a node whose `field` has the value `equals`.
 */
const EndWarningSchema = z.object({
  consequence: z.string().min(1).max(200),
  unless: z
    .object({ field: z.string().min(1).max(80), equals: z.string().max(80) })
    .optional(),
});
export type EndWarning = z.infer<typeof EndWarningSchema>;

export const PortDeclarationSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("fixed"),
    port: PortSchema,
    label: z.string().max(200),
    kind: z.string().max(40).optional(),
    endWarning: EndWarningSchema.optional(),
  }),
  z.object({
    source: z.literal("list"),
    field: z.string().min(1).max(80),
    port: z.string().min(1).max(80),
    label: z.string().max(200),
    kind: z.string().max(40).optional(),
  }),
]);

export interface FlowPort {
  /** The stable name stored on edges: "1", "intent:yes", "no-answer", "done", ... */
  port: string;
  /** What the editor shows: "Press 1", "Says: Yes", "No answer". */
  label: string;
  /** What the port means ("next", "key", "intent", "no-answer", ...); open, never a closed enum. */
  kind: string;
  /** Set when ending the call from here deserves a warning (see {@link EndWarning}). */
  endWarning?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Fill the `{name}` placeholders of `template` from a list item; `undefined` when one has no value. */
function fillTemplate({
  template,
  item,
}: {
  template: string;
  item: unknown;
}): string | undefined {
  let missing = false;
  const filled = template.replaceAll(/\{(\w+)\}/g, (_match, key: string) => {
    const value =
      typeof item === "string"
        ? key === "item"
          ? item
          : undefined
        : isRecord(item)
          ? item[key]
          : undefined;
    // A label is shown while a node is still being filled in: an item without
    // a label falls back to its id so the port still reads sensibly.
    const text =
      typeof value === "string" || typeof value === "number"
        ? String(value)
        : key === "label" && isRecord(item) && typeof item.id === "string"
          ? item.id
          : undefined;
    if (text === undefined || text === "") missing = true;
    return text ?? "";
  });
  return missing ? undefined : filled;
}

/** The output ports a node type declares, for the node's current configuration. */
export function resolvePorts({
  declarations,
  node,
}: {
  declarations: readonly PortDeclaration[];
  node: Readonly<Record<string, unknown>>;
}): FlowPort[] {
  const ports: FlowPort[] = [];
  for (const declaration of declarations) {
    if (declaration.source === "fixed") {
      const { endWarning } = declaration;
      const warns =
        endWarning &&
        !(
          endWarning.unless &&
          node[endWarning.unless.field] === endWarning.unless.equals
        );
      ports.push({
        port: declaration.port,
        label: declaration.label,
        kind: declaration.kind ?? "fixed",
        ...(warns ? { endWarning: endWarning.consequence } : {}),
      });
      continue;
    }
    const items = node[declaration.field];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const port = fillTemplate({ template: declaration.port, item });
      if (port === undefined) continue;
      ports.push({
        port,
        label: fillTemplate({ template: declaration.label, item }) ?? port,
        kind: declaration.kind ?? "list",
      });
    }
  }
  return ports;
}

// ---------------------------------------------------------------------------
// The node type DTO
// ---------------------------------------------------------------------------

/** A ready-made starting point of a node type shown in the palette ("Acknowledge" and "Decline" of one `action` type). */
export const FlowNodeVariantSchema = z.object({
  key: z.string().min(1).max(40),
  label: z.string().max(100),
  description: z.string().max(300).optional(),
  /** Prefix of the ids of new nodes of this variant (`acknowledge`, `acknowledge-2`). */
  idBase: z.string().min(1).max(40).optional(),
  /** Lucide icon name of this variant, when it differs from the type's. */
  icon: pluginIconSchema.optional(),
  /** Configuration fields this variant sets over the type's defaults. */
  config: z.record(z.string(), z.unknown()),
  /** The `config` keys that make a node THIS variant (default: all of them), so editing the other fields keeps its name. */
  matchFields: z.array(z.string().min(1).max(80)).max(20).optional(),
});
export type FlowNodeVariant = z.infer<typeof FlowNodeVariantSchema>;

/** A localized text field of a node's configuration: checked for `{{variables}}` by the validator. */
export const FlowNodeTextFieldSchema = z.object({
  /** The configuration field holding a `{ locale: text }` map. */
  field: z.string().min(1).max(80),
  /** What the validator calls it in a message ("prompt", "confirmation"). */
  label: z.string().min(1).max(60),
});
export type FlowNodeTextField = z.infer<typeof FlowNodeTextFieldSchema>;

export const FlowNodeTypeInfoSchema = z.object({
  /** The plugin-qualified type id stored on nodes (`voice.say`). */
  id: FlowNodeTypeIdSchema,
  /** The id of the plugin that contributed the node type. */
  pluginId: z.string().min(1).max(100),
  label: z.string().max(100),
  description: z.string().max(500).optional(),
  /** Lucide icon name (or a brand icon). */
  icon: pluginIconSchema.optional(),
  /** Open grouping label for the palette ("speak", "ask", "decide"); unknown values render as "Other". */
  category: z.string().max(40).optional(),
  /** Ascending sort position in the palette. */
  order: z.number().optional(),
  /** The output ports, derived from a node's configuration. Empty: a terminal node (the call ends there). */
  ports: z.array(PortDeclarationSchema).max(20),
  /** True when the node waits for the caller and carries a retry limit: loops through it end as a timeout. */
  asksCaller: z.boolean(),
  /** The configuration field that holds the decision the node records ("acknowledge"/"decline"), when it records one. */
  recordsOutcome: z.object({ field: z.string().min(1).max(80) }).optional(),
  /** The localized text fields the validator checks for variables. */
  textFields: z.array(FlowNodeTextFieldSchema).max(20),
  /** Prefix of the ids of new nodes (`ask`, `say`). */
  idBase: z.string().min(1).max(40),
  /** The version of the configuration schema: a new node is stamped with it (`configVersion`), so an older stored node can be migrated. */
  configVersion: z.number().int().min(1).max(1000).default(1),
  /** The configuration of a new node, before any variant. */
  defaultConfig: z.record(z.string(), z.unknown()),
  variants: z.array(FlowNodeVariantSchema).max(20),
  /** JSON Schema of the configuration: what the generic form of the inspector renders. */
  configSchema: z.record(z.string(), z.unknown()),
  /** Stability and docs, as every registry entry declares them. */
  stability: z.enum(["stable", "beta", "experimental"]).optional(),
  docsUrl: z.string().max(500).optional(),
});
export type FlowNodeTypeInfo = z.infer<typeof FlowNodeTypeInfoSchema>;

// ---------------------------------------------------------------------------
// The catalog: what every pure function works from
// ---------------------------------------------------------------------------

/** The node types the editor and the validator know about. Built from the DTOs or from the backend registry. */
export interface FlowNodeCatalog {
  list(): readonly FlowNodeTypeInfo[];
  get(args: { type: string }): FlowNodeTypeInfo | undefined;
}

export function createFlowNodeCatalog({
  types,
}: {
  types: readonly FlowNodeTypeInfo[];
}): FlowNodeCatalog {
  const byId = new Map(types.map((info) => [info.id, info]));
  return {
    list: () => types,
    get: ({ type }) => byId.get(type),
  };
}

/** The configuration fields of a node: everything except the envelope. */
export function configOf({
  node,
}: {
  node: Readonly<FlowNode>;
}): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(node).filter(([key]) => !NODE_ENVELOPE_KEYS.includes(key)),
  );
}

/** The output ports of a node. A node of an unknown type has none. */
export function outputPortsOf({
  node,
  catalog,
}: {
  node: Readonly<Record<string, unknown>> & { type: string };
  catalog: FlowNodeCatalog;
}): FlowPort[] {
  const info = catalog.get({ type: node.type });
  return info ? resolvePorts({ declarations: info.ports, node }) : [];
}

/** The variant of `info` whose configuration values the node has, if any. */
export function variantOf({
  info,
  node,
}: {
  info: FlowNodeTypeInfo;
  node: Readonly<Record<string, unknown>>;
}): FlowNodeVariant | undefined {
  return info.variants.find((variant) =>
    (variant.matchFields ?? Object.keys(variant.config)).every(
      (key) =>
        JSON.stringify(node[key]) === JSON.stringify(variant.config[key]),
    ),
  );
}

/** A short human name for a node: its variant ("Acknowledge"), else its type ("Ask for a key"). Never the type id. */
export function nodeTitle({
  node,
  catalog,
}: {
  node: Readonly<Record<string, unknown>> & { type: string };
  catalog: FlowNodeCatalog;
}): string {
  const info = catalog.get({ type: node.type });
  if (!info) return "Unknown step";
  return variantOf({ info, node })?.label ?? info.label;
}

/** What the palette (and a "New step" choice) can add. */
export interface PaletteItem {
  /** Stable key: the type id, or `typeId#variantKey`. */
  key: string;
  type: string;
  variantKey?: string;
  label: string;
  help: string;
  icon?: PluginIcon;
  category?: string;
}

/** One palette item per node type, or per variant of a type that has variants, in registry order. */
export function paletteItemsOf({
  catalog,
}: {
  catalog: FlowNodeCatalog;
}): PaletteItem[] {
  const sorted = catalog
    .list()
    .toSorted(
      (a, b) =>
        (a.order ?? 1000) - (b.order ?? 1000) || a.label.localeCompare(b.label),
    );
  return sorted.flatMap((info): PaletteItem[] => {
    const common = {
      type: info.id,
      ...(info.icon === undefined ? {} : { icon: info.icon }),
      ...(info.category === undefined ? {} : { category: info.category }),
    };
    if (info.variants.length === 0) {
      return [
        {
          key: info.id,
          ...common,
          label: info.label,
          help: info.description ?? "",
        },
      ];
    }
    return info.variants.map((variant) => ({
      key: `${info.id}#${variant.key}`,
      ...common,
      ...(variant.icon === undefined ? {} : { icon: variant.icon }),
      variantKey: variant.key,
      label: variant.label,
      help: variant.description ?? info.description ?? "",
    }));
  });
}

export function paletteItemOf({
  catalog,
  key,
}: {
  catalog: FlowNodeCatalog;
  key: string;
}): PaletteItem | undefined {
  return paletteItemsOf({ catalog }).find((item) => item.key === key);
}
