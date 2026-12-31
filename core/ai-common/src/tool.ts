import type { JsonSchemaNode } from "./preview-details";
import { z } from "zod";
import {
  pluginIconSchema,
  type CallFactKey,
  type CallNameLookup,
  type PluginIcon,
  type Text,
} from "@checkstack/common";

/**
 * Effect classification for an AI tool. REQUIRED on every tool and never
 * inferred from the procedure verb — a `mutation` operationType is not the
 * same as a destructive effect.
 *
 * - `read`: no side effect outside the platform and no destination or code the
 *   caller chose; auto-runs in chat and over MCP.
 * - `mutate`: changes state, or reaches a destination / runs code the caller
 *   chose; gated behind the two-step propose -> apply flow.
 * - `destructive`: deletes data, revokes access, acts as someone else or
 *   installs code; same propose -> apply gate, always confirmed by a person.
 */
export const AiToolEffectSchema = z.enum(["read", "mutate", "destructive"]);
export type AiToolEffect = z.infer<typeof AiToolEffectSchema>;

/**
 * The transports an AI tool can be offered over. `chat` is the interactive
 * assistant, `mcp` is the external MCP server, `automation` is the headless
 * agent runner behind the automation "AI action".
 */
export const AiTransportSchema = z.enum(["chat", "mcp", "automation"]);
export type AiTransport = z.infer<typeof AiTransportSchema>;

/**
 * One changed field in a before -> after diff, surfaced on a confirm/applied card
 * so the operator always sees exactly WHAT changed (especially for updates), in
 * both approve and auto modes. `path` is a dotted field path; a `before` of
 * `undefined` means the field was added, an `after` of `undefined` means removed.
 */
export interface AiFieldDiff {
  path: string;
  /**
   * What a person calls this field ("Block Intro > Text"). Set it when `path`
   * contains an id or an internal name; otherwise the label comes from the
   * input schema, else from the path.
   */
  label?: string;
  before: unknown;
  after: unknown;
  /**
   * JSON Schema of the value, for a field the tool's input schema leaves open
   * (a check item's or a widget's own config). `diffConfig` sets it.
   */
  schema?: JsonSchemaNode;
}

/**
 * Human-readable preview returned by a tool's `dryRun` and shown on a confirm
 * card (chat) or returned for a follow-up `apply` call (MCP). Phase 3 consumes
 * the `payload`; Phase 1 only defines the shape.
 */
export interface AiProposalPreview<TPayload = unknown> {
  /** One-line, model/human-facing summary of what `apply` will do. */
  summary: string;
  /** The validated, ready-to-apply payload captured at propose time. */
  payload: TPayload;
  /**
   * Optional before -> after diff for an UPDATE proposal. Surfaced on the confirm
   * card (approve mode) and the applied card (auto mode) so a change is always
   * visible. Omit for a create (the whole payload is new).
   */
  diff?: AiFieldDiff[];
  /**
   * Readable rows of what the proposal does ("Target URL: https://...",
   * "Assigned to: Checkout API"), shown on the confirm / applied card instead
   * of the raw payload. A tool with a richer understanding of its draft (names
   * resolved, collectors described) supplies them; otherwise the platform
   * derives them from the payload and the input schema (`buildPreviewDetails`).
   */
  details?: AiPreviewDetail[];
  /**
   * Display name by record id, for every id the card would otherwise print
   * (in the summary, the rows and the changes). An id of a record that is
   * missing or not readable by the caller maps to "Unknown <thing>".
   */
  names?: Record<string, string>;
}

/**
 * One change of a confirm / applied card in plain words ("Runs every",
 * "1 minute", "2 minutes"), built from an {@link AiFieldDiff} by
 * `buildChangeRows`. A missing side means the field was empty before / is
 * empty after.
 */
export interface AiChangeRow {
  label: string;
  before?: string;
  after?: string;
  /** Long or multi-line text (a script, a body): shown line by line. */
  multiline?: boolean;
}

/** One readable row of a proposal preview. */
export interface AiPreviewDetail {
  label: string;
  value: string;
  /** Long or multi-line text (a script, a body): shown as a block. */
  multiline?: boolean;
}

/**
 * Text the model reads, never a person: English, not translated, so a plain
 * string and not a `Text`.
 */
export type ModelText = string;

/** How a team grant can stand in for a tool's global access rule. */
export interface AiToolTeamGate {
  /** Fully qualified id of the rule the gate stands in for. */
  ruleId: string;
  /** Qualified resource type team grants are keyed on. */
  objectType: string;
  /** Grant level the caller needs on that type. */
  action: "read" | "operate" | "manage";
}

/**
 * A transport-agnostic, callable AI tool — the spine of the AI platform.
 *
 * The same descriptor backs both transports: the internal chat agent loop
 * (Phase 4) and the external MCP server (Phase 2/3). Its `input` zod schema is
 * serialized to JSON Schema for both OpenAI function calling and MCP tool defs
 * via the shared `toJsonSchema()` serializer — there is no second serializer.
 *
 * @template TInput  - validated tool input
 * @template TOutput - tool result shape
 * @template TPrincipal - the authenticated caller; the backend supplies the
 *   concrete `AuthUser` type. Kept generic here so `ai-common` does not depend
 *   on `@checkstack/backend-api`.
 */
export interface AiTool<
  TInput = unknown,
  TOutput = unknown,
  TPrincipal = unknown,
  TRpc = unknown,
> {
  /** Auto-qualified by plugin id on registration, e.g. "automation.propose". */
  id: string;
  /** What the tool does and when to call it (the OpenAI / MCP tool description). */
  description: ModelText;
  /** zod input; serialized to JSON Schema via `toJsonSchema()` for both transports. */
  input: z.ZodType<TInput>;
  /** Optional zod output; documents the tool result shape to the model. */
  output?: z.ZodType<TOutput>;
  /** Effect classification. REQUIRED. Never inferred from the verb. */
  effect: AiToolEffect;
  /**
   * For a `mutate` tool: true for an input that must be handled like a
   * destructive one. Ask `aiCallEffect` (`@checkstack/common`), never this
   * directly.
   */
  destructiveWhen?: (input: unknown) => boolean;
  /**
   * Fully-qualified access-rule IDs the principal must satisfy to see/call
   * this tool. SAME vocabulary as OAuth scopes AND the `autoAuthMiddleware`
   * access-rule IDs (`<pluginId>.<resource>.<level>`).
   */
  requiredAccessRules: string[];
  /**
   * Set for a tool whose procedure is team-scopable (its contract declares an
   * instance mode other than `global`). A caller who lacks the global rule is
   * still offered the tool when they hold a team grant of `objectType`, the same
   * verdict the frontend's `useProcedureAccess` reaches. The handler-side check
   * stays the authority on every call. Absent for global-only tools.
   */
  teamGate?: AiToolTeamGate;
  /**
   * The tool does something only the signed-in person may do (see
   * `ProcedureMetadata.interactiveOnly`). It is never offered to a caller that
   * uses a personal access token or a connected app. Projected tools take it
   * from their contract; a hand-written tool sets it when a procedure it calls
   * declares it.
   */
  interactiveOnly?: true;
  /**
   * Optional transport restriction. Omitted means the tool is offered over every
   * transport. Applied by the resolver (offering) AND the executor (calling), so
   * a chat-only tool can never be invoked over MCP even by name.
   */
  transports?: AiTransport[];
  /**
   * Core tools are always offered to chat and headless agents without a
   * discovery step. Every other tool is discovered through `ai.findTools` and
   * activated for the rest of the conversation / run. Keep the core set small.
   */
  core?: boolean;
  /**
   * Opt-in to the phone call assistant. Only a `read` tool that sets this is
   * ever offered on a call; set from the contract's `ai.callAssistant` for
   * projected tools, by the author for hand-authored ones.
   */
  callAssistant?: boolean;
  /** A call assistant tool that is offered without discovery first. */
  callAssistantFirst?: boolean;
  /** Read before a call's first model request, filled from the call's facts. */
  callAssistantFacts?: Readonly<Record<string, CallFactKey>>;
  /** Finds a missing call fact from a name in the call variables. */
  callAssistantNameLookup?: CallNameLookup;
  /**
   * REQUIRED short, sentence-case human name of the tool ("List systems").
   * Shown in the chat status line, the approval / propose UI and tool pickers.
   * Never derived from `name`.
   */
  label: Text;
  /** Group the tool is listed under in pickers and approval UI. */
  category?: Text;
  /** Icon shown next to the title. */
  icon?: PluginIcon;
  /**
   * Optional pure, defensive model-facing projection of the tool's output (read
   * tools). The executor still runs the full call as the principal; this only
   * trims the result before it enters a model context window.
   */
  projectResult?: (output: unknown) => unknown;
  /**
   * For mutate / destructive tools: optional dry-run used by `propose` (Phase
   * 3). Returns a human-readable summary plus the validated payload to apply.
   * Read tools never define this.
   */
  dryRun?(args: {
    input: TInput;
    principal: TPrincipal;
    /** USER-scoped RPC client (see `execute`); use it for any plugin call. */
    rpcClient: TRpc;
    /** The transport driving this call, when the executor knows it. */
    transport?: AiTransport;
  }): Promise<AiProposalPreview>;
  /**
   * The actual call. For mutate / destructive tools this is only reached via
   * `apply` (Phase 3); read tools call it directly.
   *
   * `rpcClient` is a USER-SCOPED client bound to the ORIGINATING user: any
   * plugin procedure it calls re-enters the live router as that user, so
   * handler-side authorization (access rules AND per-resource/team scoping) is
   * enforced exactly as a direct UI/RPC call. A tool MUST use this client for
   * plugin calls; it must NEVER capture a trusted service client, which would
   * bypass the user's authorization and broaden access.
   */
  execute(args: {
    input: TInput;
    principal: TPrincipal;
    rpcClient: TRpc;
    /** The transport driving this call, when the executor knows it. */
    transport?: AiTransport;
  }): Promise<TOutput>;
}

/**
 * Serialized, transport-facing view of a tool (no executors, no zod). This is
 * what introspection RPCs and the MCP tool list return — it carries the JSON
 * Schema for the input, never any executor closure.
 */
export const AiToolDescriptorSchema = z.object({
  name: z.string(),
  description: z.string(),
  effect: AiToolEffectSchema,
  /** Input JSON Schema (produced by `toJsonSchema()`). */
  inputSchema: z.record(z.string(), z.unknown()),
  /** Output JSON Schema, when the tool declares an `output`. */
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  requiredAccessRules: z.array(z.string()),
  /** Transports the tool is offered over; omitted means all of them. */
  transports: z.array(AiTransportSchema).optional(),
  /** Whether the tool is always offered to chat / headless agents. */
  core: z.boolean().optional(),
  /** Human name of the tool (resolved text). Required. */
  title: z.string().min(1),
  /** Group the tool is listed under (resolved text). */
  category: z.string().optional(),
  /** Icon name or the plugin's own logo. */
  icon: pluginIconSchema.optional(),
});
export type AiToolDescriptor = z.infer<typeof AiToolDescriptorSchema>;
