import { z } from "zod";
import {
  createExtensionPoint,
  type OwnedRegistry,
  type OwnedRegistryEntry,
} from "@checkstack/backend-api";
import {
  resolveText,
  type PluginIcon,
  type RegistryDefinition,
  type Text,
  type Versioned,
  toJsonSchema,
} from "@checkstack/common";
import {
  FlowNodeTypeInfoSchema,
  createFlowNodeCatalog,
  type CallCommand,
  type CompiledCallFlow,
  type CallOutcome,
  type ComposeRequest,
  type CompiledFlowNode,
  type FlowNodeCatalog,
  type FlowNodeTypeInfo,
  type InterpreterEvent,
  type PortDeclaration,
  pluginMetadata,
} from "@checkstack/voice-common";

/**
 * A flow node TYPE: what one kind of node in a call flow is and does. Every
 * node a call flow has is an instance of a registered node type, and the six
 * built-in types (`voice.say`, `voice.keypress`, ...) are registered through
 * the very same extension point a plugin uses.
 *
 * A node type declares, in one place:
 * - its CONFIGURATION (`config`: a `Versioned` zod schema; the node's own
 *   fields are stored flat beside the node envelope, and `configVersion` on
 *   the node says which version they were saved at, so a plugin can migrate
 *   them),
 * - its OUTPUT PORTS (`ports`, as data derived from the configuration, so the
 *   editor in the browser and the validator on the server agree),
 * - how it COMPILES (render the node's texts for one locale and call
 *   variables into plain fields a provider receives),
 * - how it RUNS (`enter` when the call reaches it, `onEvent` for the answers
 *   of a node that waits for the caller).
 *
 * Declare one with {@link defineFlowNodeType} and contribute it with
 * `register` on {@link flowNodeTypeExtensionPoint}; a plugin may also contribute
 * an editor with `defineFlowNodeEditor` (`@checkstack/voice-common`), or rely
 * on the generic form the flow editor builds from `config`.
 */

/** What a node's `enter` knows about the call around it. */
export interface FlowNodeRunContext {
  /** The text the assistant composed for this node (when its compile asked for it and the assistant answered in time). */
  composed: string | undefined;
  /** The prompts the interpreter itself speaks (an invalid key, an answer not understood, ...). */
  messages: CompiledCallFlow["messages"];
  /** The decision recorded so far, when there is one. */
  outcome?: CallOutcome;
  /** How the spoken conversation of this call has gone so far. */
  conversation?: {
    /** A short follow-up question was already asked on this call. */
    followedUp: boolean;
    /** Spoken turns in a row that ended without an answer. */
    unanswered: number;
  };
}

/** What a node does when the call reaches it. */
export type FlowNodeStep =
  /**
   * Run `commands`, optionally record the call's `outcome` (the decision of an
   * acknowledge node), and continue through output `port`. A port with no
   * connection ends the call.
   */
  | {
      kind: "leave";
      port: string;
      commands?: CallCommand[];
      outcome?: CallOutcome;
    }
  /** Run `commands`, then end the call with `outcome` (a decision recorded earlier wins). */
  | { kind: "end"; commands?: CallCommand[]; outcome: CallOutcome }
  /**
   * Ask the caller: send `command` (a `gather` or `listen`) and wait for their
   * answer. The node may be reached `maxVisits` times in one call (the first
   * ask plus its retries); past that the call ends as a timeout. A node that
   * waits MUST declare `asksCaller: true`, so the validator allows loops
   * through it.
   */
  | { kind: "wait"; command: CallCommand; maxVisits: number };

/** What a waiting node does with the caller's answer. */
export type FlowNodeEventStep =
  /** Continue through output `port` after running `commands`. */
  | { kind: "leave"; port: string; commands?: CallCommand[] }
  /**
   * Run `commands`, then ask the same node again. It counts as a retry unless
   * the caller was `answered` (a node gets `MAX_SPOKEN_ANSWERS` of those
   * before they count too). `prompt` is asked instead of the node's own. With
   * `exhausted`, a node out of retries leaves through that port instead of
   * ending the call as a timeout.
   */
  | {
      kind: "ask-again";
      commands?: CallCommand[];
      prompt?: string;
      answered?: boolean;
      /** A spoken turn that ended without an answer: `ctx.conversation` counts them in a row. */
      failed?: boolean;
      /** It failed because the person's words were not understood. */
      misheard?: boolean;
      exhausted?: { port: string; commands?: CallCommand[] };
    }
  /**
   * Run `commands`, then hang up: the caller wants to end the call. It decides
   * nothing about the alert (a decision recorded earlier stands).
   */
  | { kind: "end"; commands?: CallCommand[] }
  /** Not an answer this node understands: nothing happens. */
  | { kind: "ignore" };

/** The answers a waiting node receives. A timeout is handled by the interpreter: it follows the `no-answer` port. */
export type FlowNodeAnswer = Extract<
  InterpreterEvent,
  { type: "digits" | "speech" }
>;

/** What a node's `compile` knows about the call it compiles for. */
export interface FlowNodeCompileContext {
  locale: string;
  /** The call variables (`system.name`, `problem.title`, ...), already made safe to speak. */
  variables: Record<string, string>;
  /** Pick the text of the compile locale (falling back to English) from a `{ locale: text }` map and render its `{{variables}}`. */
  render(args: { text: Record<string, string> | undefined }): string;
}

/** A ready-made starting point of a node type shown in the palette. */
export interface FlowNodeVariantDefinition {
  key: string;
  label: Text;
  description?: Text;
  /** Prefix of the ids of new nodes of this variant. */
  idBase?: string;
  icon?: PluginIcon;
  /** Configuration fields this variant sets over the type's defaults. */
  config: Record<string, unknown>;
  /** The `config` keys that make a node THIS variant (default: all of them). */
  matchFields?: readonly string[];
}

/** One problem found by a node type's own `validate`. */
export interface FlowNodeConfigIssue {
  /** The path inside the node's configuration (`["intents", 0, "id"]`). */
  path?: ReadonlyArray<string | number>;
  message: string;
}

/** A line of the call preview: what the node says or does, in words. */
export interface FlowNodePreviewLine {
  /** The verb of the node as shown ("Says", "Asks", "Waits"). */
  kind: string;
  text: string;
  /** True when `text` is the fallback of an assistant-written node. */
  fallback?: boolean;
  /** True when `text` is words the call speaks aloud (shown in quotes); false for a description. */
  spoken?: boolean;
}

/**
 * The ERASED node type the registry stores: every handler takes the config (or
 * the compiled node) as `unknown`. Never write one by hand: declare node types
 * with {@link defineFlowNodeType}, which validates before calling your typed
 * handlers.
 */
export interface FlowNodeTypeDefinition extends RegistryDefinition<unknown> {
  /** The LOCAL id (`say`); the registry stores `<pluginId>.<id>`. */
  id: string;
  /** Output ports as data, derived from the node's configuration. Empty: the call ends at this node. */
  ports: readonly PortDeclaration<Text>[];
  /** True when the node waits for the caller (loops through it end as a timeout). */
  asksCaller: boolean;
  /** The configuration field holding the decision the node records ("acknowledge" / "decline"), when it records one. */
  recordsOutcome?: { field: string };
  /** The localized text fields the validator checks for variables. */
  textFields: ReadonlyArray<{ field: string; label: string }>;
  /** Prefix of the ids of new nodes (`ask`). */
  idBase: string;
  /** The configuration of a new node. */
  defaultConfig: Record<string, unknown>;
  variants: readonly FlowNodeVariantDefinition[];
  /** Validates (and defaults) the compiled node a provider receives. */
  compiled: z.ZodType<Record<string, unknown>>;
  /** Extra checks beyond the schema, on a configuration that parsed. */
  validate(args: { config: unknown }): FlowNodeConfigIssue[];
  /** The texts a call speaks, per locale: what the platform prerenders for this node. */
  spokenTexts(args: {
    config: unknown;
  }): Array<Record<string, string> | undefined>;
  compile(args: {
    config: unknown;
    ctx: FlowNodeCompileContext;
  }): Record<string, unknown> & { compose?: ComposeRequest };
  /** What the node does when the call reaches it. `node` is the compiled node (parsed with `compiled`). */
  enter(args: {
    node: CompiledFlowNode;
    ctx: FlowNodeRunContext;
  }): FlowNodeStep;
  /** What a waiting node does with an answer. */
  onEvent(args: {
    node: CompiledFlowNode;
    event: FlowNodeAnswer;
    ctx: FlowNodeRunContext;
  }): FlowNodeEventStep;
  /** The node as one line of the call preview. */
  describe(args: { node: CompiledFlowNode }): FlowNodePreviewLine;
}

/** What {@link defineFlowNodeType} takes: typed by the node's configuration and its compiled fields. */
export interface FlowNodeTypeSpec<
  TConfig,
  TCompiled extends Record<string, unknown>,
> {
  /** The LOCAL id, qualified with the contributing plugin's id by the registry (`lookup` -> `myplugin.lookup`). */
  id: string;
  label: Text;
  description?: Text;
  icon?: PluginIcon;
  /** Open grouping label for the palette ("speak", "ask", "decide", "end", ...). */
  category?: string;
  /** Ascending position in the palette. */
  order?: number;
  stability?: "stable" | "beta" | "experimental";
  docsUrl?: string;
  /** The stored configuration of the node (everything but its id, type and position). */
  config: Versioned<TConfig>;
  /** The configuration of a new node. Must satisfy `config` once the editor has filled in the required texts. */
  defaultConfig: Record<string, unknown>;
  /** Output ports as data (see {@link PortDeclaration}). */
  ports: readonly PortDeclaration<Text>[];
  /** True when the node waits for the caller (declares `wait` steps). */
  asksCaller?: boolean;
  recordsOutcome?: { field: string };
  /** The localized text fields (`{ locale: text }`) the validator checks for unknown variables and unclosed braces. */
  textFields?: ReadonlyArray<{ field: string; label: string }>;
  idBase?: string;
  variants?: readonly FlowNodeVariantDefinition[];
  /** The compiled fields the node hands to providers and to `enter` (what `compile` returns). */
  compiled: z.ZodType<TCompiled>;
  /** Extra checks on a configuration that parsed. */
  validate?(args: { config: TConfig }): FlowNodeConfigIssue[];
  /** The texts the node speaks, per locale (prerendered before the call). */
  spokenTexts?(args: {
    config: TConfig;
  }): Array<Record<string, string> | undefined>;
  /** Turn the configuration into the compiled fields. A `compose` field asks the platform to have the assistant write a text. */
  compile(args: {
    config: TConfig;
    ctx: FlowNodeCompileContext;
  }): TCompiled & { compose?: ComposeRequest };
  /** What the node does when the call reaches it. */
  enter(args: {
    node: CompiledFlowNode & TCompiled;
    ctx: FlowNodeRunContext;
  }): FlowNodeStep;
  /** What a waiting node does with an answer; leave out for a node that never waits. */
  onEvent?(args: {
    node: CompiledFlowNode & TCompiled;
    event: FlowNodeAnswer;
    ctx: FlowNodeRunContext;
  }): FlowNodeEventStep;
  /** The node as one line of the call preview (default: the label and the compiled fields). */
  describe?(args: { node: CompiledFlowNode & TCompiled }): FlowNodePreviewLine;
}

/**
 * Declare a flow node type. The returned definition validates the compiled node
 * with `compiled` before `enter` / `onEvent` / `describe` see it (a node that
 * does not parse ends the call instead of running on garbage), so the typed
 * handlers only ever receive a `TCompiled`.
 *
 * ```ts
 * defineFlowNodeType({
 *   id: "lookup",
 *   label: "Look up on-call",
 *   config: new Versioned({ version: 1, schema: z.object({ team: z.string() }) }),
 *   defaultConfig: { team: "" },
 *   ports: [{ source: "fixed", port: "next", label: "Then" }],
 *   compiled: z.object({ team: z.string() }),
 *   compile: ({ config }) => ({ team: config.team }),
 *   enter: ({ node }) => ({ kind: "leave", port: "next", commands: [{ type: "say", text: `Team ${node.team}` }] }),
 * });
 * ```
 */
export function defineFlowNodeType<
  TConfig,
  TCompiled extends Record<string, unknown>,
>(spec: FlowNodeTypeSpec<TConfig, TCompiled>): FlowNodeTypeDefinition {
  const compiled = spec.compiled;
  const withCompiled = <T>({
    node,
    ok,
    fallback,
  }: {
    node: CompiledFlowNode;
    ok: (parsed: CompiledFlowNode & TCompiled) => T;
    fallback: T;
  }): T => {
    const parsed = compiled.safeParse(node);
    // The envelope fields stay on the node; the node type's own fields are the validated ones.
    return parsed.success ? ok({ ...node, ...parsed.data }) : fallback;
  };
  return {
    id: spec.id,
    label: spec.label,
    ...(spec.description === undefined
      ? {}
      : { description: spec.description }),
    ...(spec.icon === undefined ? {} : { icon: spec.icon }),
    ...(spec.category === undefined ? {} : { category: spec.category }),
    ...(spec.order === undefined ? {} : { order: spec.order }),
    ...(spec.stability === undefined ? {} : { stability: spec.stability }),
    ...(spec.docsUrl === undefined ? {} : { docsUrl: spec.docsUrl }),
    config: spec.config,
    ports: spec.ports,
    asksCaller: spec.asksCaller ?? false,
    ...(spec.recordsOutcome === undefined
      ? {}
      : { recordsOutcome: spec.recordsOutcome }),
    textFields: spec.textFields ?? [],
    idBase: spec.idBase ?? spec.id,
    defaultConfig: spec.defaultConfig,
    variants: spec.variants ?? [],
    compiled: compiled as z.ZodType<Record<string, unknown>>,
    // `config` was validated by the caller (`parseNodeConfig`) with this node type's own `config`.
    validate: ({ config }) =>
      spec.validate?.({ config: config as TConfig }) ?? [],
    spokenTexts: ({ config }) =>
      spec.spokenTexts?.({ config: config as TConfig }) ?? [],
    compile: ({ config, ctx }) =>
      spec.compile({ config: config as TConfig, ctx }),
    enter: ({ node, ctx }) =>
      withCompiled<FlowNodeStep>({
        node,
        ok: (parsed) => spec.enter({ node: parsed, ctx }),
        // A compiled node that no longer parses (a stale stored call) ends the call.
        fallback: { kind: "end", outcome: "hangup" },
      }),
    onEvent: ({ node, event, ctx }) =>
      withCompiled<FlowNodeEventStep>({
        node,
        ok: (parsed) =>
          spec.onEvent?.({ node: parsed, event, ctx }) ?? { kind: "ignore" },
        fallback: { kind: "ignore" },
      }),
    describe: ({ node }) =>
      withCompiled<FlowNodePreviewLine>({
        node,
        ok: (parsed) =>
          spec.describe?.({ node: parsed }) ?? {
            kind: "Does",
            text: resolveText(spec.label),
          },
        fallback: { kind: "Does", text: resolveText(spec.label) },
      }),
  };
}

export interface FlowNodeTypeExtensionPoint {
  /** Contribute a flow node type. The registry qualifies its id with your plugin id (`myplugin.<id>`). */
  register(definition: FlowNodeTypeDefinition): void;
}

/** Contribute a node type that call flows can use: its configuration, ports, compile and run behavior. */
export const flowNodeTypeExtensionPoint =
  createExtensionPoint<FlowNodeTypeExtensionPoint>({
    plugin: pluginMetadata,
    id: "flowNodeType",
    contributions: { register: { ids: "local" } },
    description:
      "Contribute a node type that call flows can use: its configuration, ports, compile and run behavior.",
    since: "1.0.0",
  });

/** What the compiler, the interpreter, the validator and the preview look node types up in (the owned registry satisfies it). */
export type FlowNodeRegistry = Pick<
  OwnedRegistry<FlowNodeTypeDefinition>,
  "get" | "entries"
>;

/** The catalog DTO of one registered node type: labels resolved, JSON Schema made, ports declared. */
export function flowNodeTypeInfoOf({
  entry,
}: {
  entry: OwnedRegistryEntry<FlowNodeTypeDefinition>;
}): FlowNodeTypeInfo {
  const { definition } = entry;
  return FlowNodeTypeInfoSchema.parse({
    id: entry.id,
    pluginId: entry.ownerPluginId,
    label: resolveText(definition.label),
    ...(definition.description === undefined
      ? {}
      : { description: resolveText(definition.description) }),
    ...(definition.icon === undefined ? {} : { icon: definition.icon }),
    ...(definition.category === undefined
      ? {}
      : { category: definition.category }),
    ...(definition.order === undefined ? {} : { order: definition.order }),
    ports: definition.ports.map((port) => ({
      ...port,
      label: resolveText(port.label),
    })),
    asksCaller: definition.asksCaller,
    ...(definition.recordsOutcome === undefined
      ? {}
      : { recordsOutcome: definition.recordsOutcome }),
    textFields: definition.textFields,
    idBase: definition.idBase,
    configVersion: definition.config.version,
    defaultConfig: definition.defaultConfig,
    variants: definition.variants.map((variant) => ({
      key: variant.key,
      label: resolveText(variant.label),
      ...(variant.description === undefined
        ? {}
        : { description: resolveText(variant.description) }),
      ...(variant.idBase === undefined ? {} : { idBase: variant.idBase }),
      ...(variant.icon === undefined ? {} : { icon: variant.icon }),
      config: variant.config,
      ...(variant.matchFields === undefined
        ? {}
        : { matchFields: [...variant.matchFields] }),
    })),
    configSchema: toJsonSchema(definition.config.schema, { io: "input" }),
    ...(definition.stability === undefined
      ? {}
      : { stability: definition.stability }),
    ...(definition.docsUrl === undefined
      ? {}
      : { docsUrl: definition.docsUrl }),
  });
}

/** The catalog of every node type in `registry`: what the shared validator and graph functions work from. */
export function flowNodeCatalogOf({
  nodes,
}: {
  nodes: FlowNodeRegistry;
}): FlowNodeCatalog {
  return createFlowNodeCatalog({
    types: nodes.entries().map((entry) => flowNodeTypeInfoOf({ entry })),
  });
}
