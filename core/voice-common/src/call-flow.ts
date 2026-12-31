import { z } from "zod";
import { qualifiedIdSchema, requiredMessage } from "@checkstack/common";

/**
 * The call flow model: a graph of nodes joined by edges.
 *
 * What a node DOES is open: every node has a `type` (a plugin-qualified node
 * type id such as `voice.say`) and the platform asks that node type, through
 * the flow node type registry, for its configuration schema, its output ports
 * and its behavior. The envelope below is the only thing every node shares;
 * the rest of the fields are the node type's own configuration, stored flat
 * beside the envelope. See `FlowNodeTypeDefinition` in
 * `@checkstack/voice-backend-api`.
 *
 * Every non-terminal node has named OUTPUT PORTS ("1", "no-answer", "done",
 * ...) and an edge connects one port to the node that runs next. Every text
 * of the built-in node types is a {@link Localized} map (`{ en: "..." }`) so
 * adding a language is content, not a migration.
 *
 * A flow has ONE language ({@link FlowLanguage}): a call speaks and listens in
 * it, and every text of the flow must exist in it, so a call never mixes
 * languages.
 *
 * Loops are allowed, but every loop must pass through a node that asks the
 * caller: those carry a retry limit, which ends the call as a timeout once it
 * is used up. See `validateCallFlow`.
 */

/** Locales accepted as keys of a {@link Localized} map ("en", "de", "pt-BR"). */
export const LocaleSchema = z
  .string()
  .min(2)
  .max(16)
  .regex(
    /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/,
    "Not a locale code like en or pt-BR",
  );

/** The language of a flow that names none, and the last resort when a text is resolved. */
export const FALLBACK_LOCALE = "en";

/** The languages a call flow can be written in. Add a code (and its built-in texts) to add one. */
export const FLOW_LANGUAGES = ["en", "de"] as const;
export const FlowLanguageSchema = z.enum(FLOW_LANGUAGES);
export type FlowLanguage = z.infer<typeof FlowLanguageSchema>;

/** The names of the flow languages, as the UI (which is English) shows them. */
export const FLOW_LANGUAGE_LABELS: Record<FlowLanguage, string> = {
  en: "English",
  de: "German",
};

export const MAX_TEXT_LENGTH = 1000;
const MAX_LOCALES = 20;

/** Text per locale. At least one is non-empty; the flow's own language is checked with the whole flow. */
export const LocalizedSchema = z
  .record(LocaleSchema, z.string().max(MAX_TEXT_LENGTH))
  .refine((value) => Object.keys(value).length <= MAX_LOCALES, {
    message: `At most ${MAX_LOCALES} locales`,
  })
  .refine((value) => Object.values(value).some((text) => text.trim() !== ""), {
    message: requiredMessage({ field: "the text" }),
  });
export type Localized = z.infer<typeof LocalizedSchema>;

/** Text per locale where every text may be absent (optional texts). */
export const LocalizedOptionalSchema = z
  .record(LocaleSchema, z.string().max(MAX_TEXT_LENGTH))
  .refine((value) => Object.keys(value).length <= MAX_LOCALES, {
    message: `At most ${MAX_LOCALES} locales`,
  });

/** One DTMF key a caller can press. */
export const DtmfKeySchema = z
  .string()
  .max(1)
  .regex(/^[0-9*#]$/, "A key is a single digit 0-9, * or #");

/** Every key a keypress node may offer, in dial-pad order. */
export const DTMF_KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "*",
  "0",
  "#",
] as const;

export const NodeIdSchema = z.string().min(1).max(64);
export const PortSchema = z.string().min(1).max(80);

/** Where a node sits on the canvas. Optional: the editor lays out nodes that have none. */
export const NodePositionSchema = z.object({
  x: z.number().min(-100_000).max(100_000),
  y: z.number().min(-100_000).max(100_000),
});
export type NodePosition = z.infer<typeof NodePositionSchema>;

/** The id of a node type: plugin-qualified (`voice.say`, `myplugin.lookup`). */
export const FlowNodeTypeIdSchema = qualifiedIdSchema;

/**
 * The fields every node has, whatever its type. A call only ends at a Hang up
 * node (or at an output left unconnected in a flow that skipped validation,
 * which hangs up as a safety net). `configVersion` is the version of the node
 * type's config schema the node was saved at (absent: 1); the node type
 * migrates older ones.
 */
const nodeEnvelope = {
  id: NodeIdSchema,
  type: FlowNodeTypeIdSchema,
  position: NodePositionSchema.optional(),
  configVersion: z.number().int().min(1).max(1000).optional(),
};

/**
 * A node: the envelope plus the node type's own configuration fields. The
 * configuration is validated against the node type's schema (the registry), not
 * here, so a plugin's node type needs no change to this package.
 */
export const FlowNodeSchema = z.looseObject(nodeEnvelope);
export type FlowNode = z.infer<typeof FlowNodeSchema>;

/** The keys of {@link FlowNode} that are the envelope, not the node type's configuration. */
export const NODE_ENVELOPE_KEYS: readonly string[] = Object.keys(nodeEnvelope);

/** An edge: output `port` of node `from.nodeId` leads to node `to`. One edge per output port. */
export const FlowEdgeSchema = z.object({
  from: z.object({ nodeId: NodeIdSchema, port: PortSchema }),
  to: NodeIdSchema,
});
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

export const MAX_FLOW_NODES = 60;
export const MAX_FLOW_EDGES = 400;

/** The whole flow: what a call does. */
export const FlowGraphSchema = z.object({
  nodes: z.array(FlowNodeSchema).min(1).max(MAX_FLOW_NODES),
  edges: z.array(FlowEdgeSchema).max(MAX_FLOW_EDGES),
  entryNodeId: NodeIdSchema,
});
export type FlowGraph = z.infer<typeof FlowGraphSchema>;

export const CallFlowScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("global") }),
  z.object({ kind: z.literal("team"), teamId: z.string().min(1).max(64) }),
]);
export type CallFlowScope = z.infer<typeof CallFlowScopeSchema>;

export const CallFlowNameSchema = z.string().trim().min(1).max(120);

export const CallFlowSchema = z.object({
  id: z.string().min(1).max(64),
  name: CallFlowNameSchema,
  scope: CallFlowScopeSchema,
  graph: FlowGraphSchema,
  isDefault: z.boolean(),
});
export type CallFlow = z.infer<typeof CallFlowSchema>;

// ---------------------------------------------------------------------------
// Compiled flow: what a provider receives. Locale chosen, variables rendered,
// edges folded into each node's `routes`.
// ---------------------------------------------------------------------------

export const DEFAULT_COMPOSE_MAX_WORDS = 40;
export const MAX_COMPOSE_WORDS = 120;

/**
 * Time budgets of the AI parts of a call, in seconds. Each has a sane default
 * (the platform's own, used when a node sets none) and a bound, so a flow can
 * trade responsiveness against patience on slow hardware or a slow model.
 * The call never waits longer than the budget: the fallback text is spoken, or
 * the node asks again.
 */
export const DEFAULT_COMPOSE_BUDGET_SECONDS = 4;
export const MAX_COMPOSE_BUDGET_SECONDS = 15;

/**
 * A request, made by a node type when it compiles, to have the assistant write
 * a spoken text before the call is placed. The text arrives in the node's
 * `enter` context as `composed`; without an assistant (or past the budget) the
 * node runs with no composed text and speaks its own fallback.
 */
export const ComposeRequestSchema = z.object({
  instruction: z.string().max(MAX_TEXT_LENGTH),
  maxWords: z.number().int().min(5).max(MAX_COMPOSE_WORDS),
  budgetSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_COMPOSE_BUDGET_SECONDS)
    .default(DEFAULT_COMPOSE_BUDGET_SECONDS),
});
export type ComposeRequest = z.infer<typeof ComposeRequestSchema>;

/**
 * A compiled node: the node type's compiled fields beside the envelope below.
 * `routes` says where each output port leads (an unconnected port ends the
 * call). The compiled fields themselves are the node type's own (and are read
 * back by its `enter`/`onEvent`).
 */
export const CompiledFlowNodeSchema = z.looseObject({
  id: NodeIdSchema,
  type: FlowNodeTypeIdSchema,
  routes: z.record(PortSchema, NodeIdSchema).default({}),
  compose: ComposeRequestSchema.optional(),
});
export type CompiledFlowNode = z.infer<typeof CompiledFlowNodeSchema>;

/** A flow ready to run: one locale, variables substituted, texts final. */
export const CompiledCallFlowSchema = z.object({
  flowId: z.string().min(1).max(64),
  locale: z.string().min(2).max(16),
  /** Prompts spoken by the interpreter itself ("Sorry, that key is not valid"). */
  messages: z.object({
    invalidKey: z.string().max(MAX_TEXT_LENGTH),
    notUnderstood: z.string().max(MAX_TEXT_LENGTH),
    /** Spoken answers in a row that the assistant did not understand: the second one. */
    notUnderstoodAgain: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("Sorry, I still didn't catch that."),
    /** The assistant failed technically (error, too slow, no usable reply). */
    technicalFailure: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("Sorry, something went wrong on my side. Please ask me again."),
    /** The same, twice in a row: says what the call is about. */
    technicalFailureAgain: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("Something went wrong again."),
    /** Added to the "again" texts when the step offers keys. */
    keysHint: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("You can also use the keys."),
    /** Asked instead of the whole prompt again, after a spoken question. */
    followUp: z.string().max(MAX_TEXT_LENGTH).default("Anything else?"),
    /** The same for a step that also offers keys. */
    followUpWithKeys: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("Anything else? You can still use the keys."),
    /** Said before hanging up when the assistant has no goodbye of its own. */
    goodbye: z.string().max(MAX_TEXT_LENGTH).default("Goodbye."),
    /** Said with the goodbye while nobody has acknowledged the alert. */
    stillOpen: z.string().max(MAX_TEXT_LENGTH).default("The alert stays open."),
    /** The one question asked before an answer that did not plainly say so takes the alert. */
    confirmAcknowledge: z
      .string()
      .max(MAX_TEXT_LENGTH)
      .default("Shall I mark the alert as taken?"),
  }),
  entryNodeId: NodeIdSchema,
  /** The nodes of the flow, and one the platform may put in front (other waiting alerts). */
  nodes: z.array(CompiledFlowNodeSchema).min(1).max(MAX_FLOW_NODES + 1),
});
export type CompiledCallFlow = z.infer<typeof CompiledCallFlowSchema>;
