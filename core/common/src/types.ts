// =============================================================================
// RPC PROCEDURE METADATA
// =============================================================================

import { declaringPluginId } from "./plugin-arguments";
import type { PluginMetadata } from "./plugin-metadata";
import type { Text } from "./text";
import type { AccessRule, InstanceAccess, ResourceType } from "./access-utils";

// =============================================================================
// EDITOR TYPES - Used for multi-type editor fields
// =============================================================================

/**
 * Available editor types for multi-type editor fields.
 * Used with x-editor-types to define which editor modes are available in DynamicForm.
 *
 * - "none": Field is disabled/empty
 * - "raw": Multi-line textarea (plain text)
 * - "json": CodeEditor with JSON syntax highlighting
 * - "yaml": CodeEditor with YAML syntax highlighting
 * - "xml": CodeEditor with XML syntax highlighting
 * - "markdown": CodeEditor with Markdown syntax highlighting
 * - "formdata": Key/value pair editor (URL-encoded)
 * - "javascript": CodeEditor with JavaScript syntax highlighting and autocomplete
 * - "typescript": CodeEditor with TypeScript syntax highlighting and autocomplete
 * - "shell": CodeEditor with Shell syntax highlighting
 */
export type EditorType =
  | "none"
  | "raw"
  | "json"
  | "yaml"
  | "xml"
  | "markdown"
  | "formdata"
  | "javascript"
  | "typescript"
  | "shell";

/**
 * Qualify the `resource` of an access rule with the plugin that owns it, e.g.
 * `catalog.system`. A `resource` with a dot is already qualified and is
 * returned as it is.
 */
export function qualifyResourceType({
  pluginId,
  resource,
}: {
  pluginId: string;
  resource: string;
}): string {
  if (resource.includes(".")) return resource;
  return `${pluginId}.${resource}`;
}

/** Transports an AI tool can be offered over. */
export type AiTransport = "chat" | "mcp" | "automation";

declare const AI_TOOL_REF: unique symbol;

/**
 * A typed reference to a hand-authored AI tool. Declared ONCE with
 * {@link defineAiToolRef} in the owning plugin's `*-common`; the contract names
 * it (`ai: { handTool: ref }`) and the backend registers the tool under
 * `ref.id`, so renaming the tool is one edit and a stale reference fails to
 * compile (there is no string to drift).
 */
export interface AiToolRef {
  readonly [AI_TOOL_REF]: true;
  /** The full tool id, `<pluginId>.<id>` (also its name on MCP). */
  readonly id: string;
}

/** Declare the hand-authored tool `<pluginId>.<id>`. */
export function defineAiToolRef({
  plugin,
  id,
}: {
  plugin: Pick<PluginMetadata, "pluginId">;
  id: string;
}): AiToolRef {
  const pluginId = declaringPluginId({ plugin, what: "defineAiToolRef", args: { id } });
  return { id: `${pluginId}.${id}` } as AiToolRef;
}

/**
 * The confirm card an agent shows before a mutating call is applied.
 * Declarative on purpose (it lives in the contract, which is plain data).
 *
 * `summary` is a template: `{input.path}` and `{current.path}` placeholders are
 * filled from the call's input and from the object being changed (dotted paths;
 * `.length` works on arrays). A `[...]` group is optional: it is dropped when any
 * placeholder inside it is empty. A placeholder with no value outside a group
 * renders as `?`; `{input.flag? text}` prints ` text` only when the value is
 * set. Example:
 * `Create system "{input.name}"[ ({input.description})] in {input.groupIds.length} group(s).`
 */
export interface AiPreviewSpec {
  /** One readable line saying what the call will do. */
  summary: string;
  /**
   * Load the object being changed so the card can name it and diff it.
   * `procedure` is a READ procedure of the same contract (its key); `args` maps
   * that procedure's input fields to dotted paths in this call's input. When the
   * read returns an array (a list with no single-object read), `match` picks
   * the element whose `field` equals the value at the input path. When nothing
   * is found the dry run fails with `notFound`, so the agent self-corrects.
   */
  current?: {
    procedure: string;
    args: Record<string, string>;
    match?: { field: string; input: string };
    notFound: string;
  };
  /**
   * Update calls: a before -> after diff. Each entry maps a field path on
   * `current` (the "before" value, and the label on the card) to the dotted
   * path in the call's input that replaces it; a field the call leaves out
   * (undefined) keeps its current value. Needs `current`.
   */
  diff?: Record<string, string>;
}

/**
 * How a confirm card names the record behind an id field of a write tool's
 * input. Most fields need nothing: a field that targets a team-scopable
 * resource (by `instanceAccess`, an `x-resource` hint, or a name such as
 * `systemId`) is named by the platform. See {@link AiWriteTool.names}.
 */
export type AiNameSpec = {
  /** What the record is called in "Unknown <noun>" (default: from the field name). */
  noun?: string;
} & (
  | {
      /** The qualified resource type of the id ("catalog.system", "auth.users"). */
      resource: string;
    }
  | {
      /** The sibling input field whose value picks the resource type. */
      resourceFrom: string;
      /** Sibling value -> qualified resource type; omitted: the value is the type. */
      types?: Record<string, string>;
    }
  | {
      /**
       * Find the record with a READ procedure, run as the caller. `items` is
       * the dotted path to the list in its output (omitted: the output is the
       * list, or the record itself), `match` the item field compared with the
       * id (default `id`), `label` a template over the item (`{current.name}`;
       * default: its name, title or label).
       */
      read: {
        procedure: string;
        /** The plugin that serves `procedure` (default: the tool's own). */
        plugin?: string;
        /**
         * Procedure input field -> dotted path in the tool's input, `$id` for
         * the id being named (a single-record read, run once per id), or
         * `$ids` for all of them (a list with an id filter).
         */
        args?: Record<string, string>;
        /** Fixed input of the read, e.g. the largest `limit` it takes. */
        input?: Record<string, string | number | boolean>;
        /**
         * Run the read once per item of another list, passing the item's `id`
         * as `arg` (a channel list that needs its team).
         */
        each?: { procedure: string; plugin?: string; arg: string };
        /**
         * Follow the list's pages until every id is found. `offset` advances
         * `offset` by `input.limit`; `cursor` passes the output's `nextCursor`
         * back as `cursor`.
         */
        paging?: "offset" | "cursor";
        /**
         * The list does not hold every record the id may point at, so an id
         * it lacks is "name could not be loaded", not "Unknown".
         */
        partial?: true;
        items?: string;
        match?: string;
        label?: string;
      };
    }
  | {
      /** The value is meant to be read (a type id, a key), so the card shows it. */
      readable: true;
    }
  | {
      /** A handle the platform issued for this call (a preview, a challenge): nothing to name. */
      internal: true;
    }
);

/**
 * What a phone call can be about, as far as the thing that caused it knows: the
 * ids a call assistant may use to look things up (never spoken).
 */
export const CALL_FACT_KEYS = ["system", "problem"] as const;
export type CallFactKey = (typeof CALL_FACT_KEYS)[number];
export type CallFacts = Partial<Record<CallFactKey, string>>;

/** How a call finds a fact from a name, see `callAssistantNameLookup`. */
export interface CallNameLookup {
  /** The fact this finds. */
  fact: CallFactKey;
  /** The call variable that holds the name, for example `system.name`. */
  variable: string;
  /** The tool input that takes the name. */
  input: string;
  /** The output field that lists the rows. */
  items: string;
  /** The row field with the id. */
  id: string;
  /** The row field with the name. */
  name: string;
}

/** Fields shared by every exposed tool. */
interface AiExposedToolBase {
  /**
   * REQUIRED short, sentence-case human name of the tool ("List systems",
   * "Search documentation"). Shown in the chat status line, the approval card
   * and tool pickers, and sent as the MCP title. The platform never derives it
   * from the tool id: the plugin that owns the tool names it.
   */
  label: Text;
  /** Model-facing description: what it does, when to use it, how to get the ids it needs. May use `{{tool:<name>}}` placeholders. */
  description: string;
  /** Optional tool-name override; default `<pluginId>.<procedureKey>`. The default stays resolvable as an alias. */
  id?: string;
  /** Optional transport restriction; default all transports. */
  transports?: AiTransport[];
  /** Always offered to chat/headless agents without discovery (keep this set small). */
  core?: boolean;
}

/**
 * A read tool: runs directly, never needs approval. "Read" means no side effect
 * outside the platform and no destination or code the caller chose. A test of a
 * draft connection, a probe of a given URL and a script run are `mutate`, even
 * when they store nothing.
 */
export interface AiReadTool extends AiExposedToolBase {
  effect: "read";
  /**
   * Opt in to the phone call assistant. The assistant only ever receives read
   * tools that declare this flag (a call can change nothing), so the author of
   * an operational read tool decides whether it is safe and useful to speak
   * aloud; the platform keeps no list of plugin namespaces.
   */
  callAssistant?: true;
  /**
   * Offer a call assistant tool from its first step, without discovery first.
   * Only for what a person on a call asks about most: every one costs tokens.
   */
  callAssistantFirst?: true;
  /**
   * Read this tool BEFORE a call's first model request, filling its input from
   * what the call is about: `{ systemId: "system" }`. The tool is read (as the
   * person on the call) only when every fact it names is known; its result is
   * put into the prompt, so most questions need one model request. Declare it
   * only for what nearly every question needs: each one costs tokens. Needs
   * `callAssistant`.
   */
  callAssistantFacts?: Readonly<Record<string, CallFactKey>>;
  /**
   * Use this tool to find a fact that is missing from the name of the call, for
   * example a system from the call variable `system.name`. The result is used
   * only when exactly one row has that exact name. Needs `callAssistant`.
   */
  callAssistantNameLookup?: CallNameLookup;
  /** Optional pure, defensive model-facing lean projection of the output (return input unchanged on unexpected shape). */
  projectResult?: (output: unknown) => unknown;
}

/**
 * A mutating tool. `destructive` is for what cannot be taken back or what hands
 * out trust: deleting data, revoking access, acting as someone else, installing
 * code. It always needs a person's yes, whatever the chat's permission mode.
 * The platform generates its dry run from the procedure's own
 * input schema (every issue reported at once, with paths) and returns a
 * readable summary card; the call then runs as the user with the same authz.
 */
export interface AiWriteTool extends AiExposedToolBase {
  effect: "mutate" | "destructive";
  /**
   * For a `mutate` tool some of whose calls need the care of a destructive one
   * (a test run that sends a stored secret, an update that takes access away).
   * Return true for such an input. Pure and synchronous; see `aiCallEffect`.
   */
  destructiveWhen?: (input: unknown) => boolean;
  /** The confirm card. Omitted: the first sentence of `description`. */
  preview?: AiPreviewSpec;
  /**
   * Names for the id fields of the input the platform cannot name by itself,
   * keyed by field path without indexes (`id`, `body.environmentIds`,
   * `levels.targets.id`). A card never shows a bare record id.
   */
  names?: Record<string, AiNameSpec>;
  /** Optional pure, defensive model-facing lean projection of the output. */
  projectResult?: (output: unknown) => unknown;
}

/**
 * Contract-level AI exposure of a procedure. Every procedure with a `public`,
 * `authenticated` or `user` userType MUST declare one of the variants
 * (enforced by the type and `bun run check:ai-exposure`).
 */
export type AiProcedureExposure =
  | AiReadTool
  | AiWriteTool
  | {
      /** Deliberately not a tool. The reason is REQUIRED and specific. */
      exclude: string;
    }
  | {
      /**
       * A hand-authored tool covers this procedure (a cross-procedure workflow
       * such as a propose tool). Reference it by the typed ref from `*-common`.
       */
      handTool: AiToolRef;
    };

/**
 * Metadata interface for RPC procedures.
 * Used by contracts to define auth requirements and by backend middleware to enforce them.
 *
 * @example
 * const contract = {
 *   getStation: proc({
 *     userType: "user",
 *     access: [stationAccess.rules.read],
 *     instanceAccess: { by: "id", idParam: "id" },
 *     ai: { label: "Get station", effect: "read", description: "Get one station by id." },
 *   })
 *     .input(z.object({ id: z.string() }))
 *     .output(StationSchema),
 * };
 */
export interface ProcedureMetadataBase {
  /**
   * Which type of caller can access this endpoint.
   * - "anonymous": No authentication required, no access checks (fully public)
   * - "public": Anyone can attempt, but access rules are checked (uses anonymous role for guests)
   * - "user": Only real users (frontend authenticated)
   * - "service": Only services (backend-to-backend)
   * - "authenticated": Either users or services, but must be authenticated (default)
   */
  userType: ProcedureUserType;

  /**
   * Whether the procedure is a read (`query`: `useQuery`, REST `GET`) or a write
   * (`mutation`: `useMutation`, REST `POST`). RESOLVED by `proc()` from
   * `ai.effect` (see {@link ProcedureExposure}) and always present on a
   * contract's stored metadata; write it by hand only where `ProcedureExposure`
   * requires it (excluded / hand-tool / service / anonymous procedures, and a
   * read-effect POST).
   */
  operationType?: ProcedureOperationType;

  /**
   * Unified access rules combining access rules and resource-level access control.
   * Each rule specifies the access rule ID, access level, and optional instance-level checks.
   *
   * User must satisfy ALL rules (AND logic).
   *
   * @example
   * ```typescript
   * const read: AccessRule[] = [catalogAccess.system.read];
   * const manage: AccessRule[] = [catalogAccess.system.manage];
   * const both: AccessRule[] = [catalogAccess.group.manage, catalogAccess.system.manage]; // Both required
   * ```
   */
  access: AccessRule[];

  /**
   * How the access rules are scoped to INSTANCES (team grants): exactly one
   * mode, a discriminated union on `by`. REQUIRED by type whenever `access`
   * names a rule of a team-scopable resource (one minted by `defineResource`)
   * on a `public` / `authenticated` / `user` procedure; say
   * `{ by: "global" }` to assert the endpoint is deliberately not team-scoped.
   *
   * @example
   * ```typescript
   * // Single endpoint scoped by the system id in the input
   * getIncidentsForSystem: proc({
   *   userType: "public",
   *   access: [incidentAccess.incident.read],
   *   instanceAccess: { by: "parent", type: catalogResourceTypes.system, idParam: "systemId" },
   *   ai: { label: "Incidents of a system", effect: "read", description: "List a system's incidents." },
   * })
   *
   * // Bulk read keyed by system id
   * getBulkIncidentsForSystems: proc({
   *   userType: "public",
   *   access: [incidentAccess.incident.read],
   *   instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, key: "incidents" },
   *   ai: { label: "Incidents of systems", effect: "read", description: "List incidents per system." },
   * })
   * ```
   */
  instanceAccess?: InstanceAccess;

  /**
   * Only the person themselves may make this call, in their own signed-in
   * session: the platform refuses every delegated credential (a personal access
   * token, an app connected over OAuth / MCP), whatever it was granted. Declare
   * it on a procedure that changes a sign-in credential, the contact address, a
   * delivery channel, a session, a token or a team's members, because what such
   * a call changes outlives the credential that made it. Applications and
   * services act for themselves and are not affected.
   */
  interactiveOnly?: true;

  /** Restrict service-to-service calls to specific plugin IDs */
  serviceScope?: string[];

  /**
   * Human-readable authorization note for authz the declarative modes CANNOT
   * express and that is therefore enforced in the HANDLER (a compound OR, a
   * graded verdict, a DB-derived set, ids buried in nested config). It is
   * rendered into the generated API docs (via `buildAuthorizationSpec`) so the
   * endpoint's real rule is visible rather than understated.
   *
   * DRIFT GUARD: this note is NOT self-verifying prose. Per
   * `.claude/rules/rlac.md`, every handler-enforced authz check MUST live in an
   * extracted, PURE decision function with BEHAVIORAL tests (allow + deny per
   * principal), and the note MUST describe exactly what those tests pin. The
   * tests are the guarantee; the note is the doc surface derived from them. Use
   * ONLY for handler-enforced authz - a declared `instanceAccess` mode documents
   * itself and needs no note.
   */
  accessNote?: {
    /** One-paragraph statement of the authorization, for API-doc readers. */
    summary: string;
  };

  /**
   * Declares that a successful call PERMANENTLY DELETES objects of a
   * team-scopable resource type, so the platform drops their team grants
   * (relation tuples) automatically after the handler succeeds. Without it a
   * deleted object leaves its grants behind as orphans (a team page then lists
   * a grant on something that no longer exists). Grants are removed best-effort
   * after the handler returns; the boot/periodic orphan sweep in auth catches
   * anything a non-RPC path (a cascade, a GitOps reconcile) leaves behind.
   *
   * Name WHERE the deleted ids are:
   * - `idParam`: input path of the single deleted id (`"id"`), or
   * - `resultsKey`: output list of per-id outcomes (`{ id, status }`, as the
   *   `bulkDelete*` procedures return). Ids reported `deleted` or `notFound`
   *   lose their grants; `error` and `forbidden` ids are left alone.
   *
   * `resourceType` is the qualified type the grants are keyed on (the
   * `*ResourceTypes` constant of the owning plugin's `*-common`).
   *
   * @example
   * ```typescript
   * deleteIncident: proc({
   *   userType: "authenticated",
   *   access: [incidentAccess.incident.manage],
   *   instanceAccess: { by: "id", idParam: "id" },
   *   deletes: { resourceType: incidentResourceTypes.incident, idParam: "id" },
   *   ai: { label: "Delete incident", effect: "destructive", description: "Delete an incident." },
   * })
   * ```
   */
  deletes?: DeletesDeclaration;

  /**
   * Marks the procedure as deprecated. Surfaced as `deprecated: true` in
   * OpenAPI, `@deprecated` in the SDK, a badge in the API docs UI and a
   * "deprecated" note on the AI tool (agents avoid deprecated tools). A
   * deprecated procedure stays for at least one minor release and is removed
   * only in the next contract version (see the api-versioning policy).
   */
  deprecated?: ProcedureDeprecation;

  /**
   * Set by `defineSettings` on the get / update procedures it emits. The host
   * implements these itself (`env.registerSettings`), so the plugin's router
   * omits them. Never set it by hand.
   */
  settings?: { id: string; kind: "get" | "update" };

  /**
   * The realtime signal(s) a SUCCESSFUL call broadcasts, so the handler does
   * not call `signalService.broadcast` itself and a mutation cannot forget it.
   * The framework broadcasts after the handler returns; a failed handler
   * broadcasts nothing, and a failed broadcast never fails the call.
   *
   * - `emits: SIGNAL`: the payload is the procedure's output merged over its
   *   input, parsed through the signal's payload schema (unknown keys dropped).
   *   Use it when the payload is made of fields the call already carries.
   * - `emits: emitsSignal({ signal, payload })`: build the payload from
   *   `{ input, output }` yourself (typed against the signal).
   *
   * Keep a manual `broadcast` for events that no procedure call causes (a
   * health-check result, a heartbeat) or whose payload needs state the call
   * does not return.
   */
  emits?: ProcedureEmission | readonly ProcedureEmission[];

  /**
   * The procedure changes an object a GitOps repository manages. The
   * framework refuses the call (`FORBIDDEN`, before the handler runs, and
   * after authorization succeeded) when the object named by `input[idParam]`
   * has GitOps provenance, so a handler never carries its own lock check.
   * Declare it on EVERY procedure that writes to such an object, including
   * its sub-resources (a system's links, contacts and group memberships).
   *
   * `kind` is the GitOps kind the object is managed as (`"System"`, the same
   * string `registerKind` uses); `idParam` is the input path (dotted) of the
   * object's platform id.
   *
   * @example
   * ```typescript
   * updateSystem: proc({
   *   userType: "authenticated",
   *   access: [catalogAccess.system.manage],
   *   instanceAccess: { by: "id", idParam: "id" },
   *   gitops: { kind: "System", idParam: "id" },
   *   ai: { label: "Update system", effect: "mutate", description: "Update a system." },
   * })
   * ```
   */
  gitops?: GitOpsLockDeclaration;
}

/** See {@link ProcedureMetadata.gitops}. */
export interface GitOpsLockDeclaration {
  /**
   * Namespace of the kind (the part of its apiVersion before the slash).
   * Left out for Checkstack's own kinds.
   */
  namespace?: string;
  /** The GitOps kind the object is managed as (e.g. `"System"`). */
  kind: string;
  /** Input path (dotted) of the managed object's platform id. */
  idParam: string;
}

/**
 * The part of a signal definition `common` needs to name one (the full
 * `Signal` lives in `@checkstack/signal-common`, which depends on this package).
 */
export interface EmittedSignalRef {
  readonly id: string;
  readonly pluginId: string;
}

/** See {@link ProcedureMetadataBase.emits}. */
export type ProcedureEmission =
  | EmittedSignalRef
  | {
      readonly signal: EmittedSignalRef;
      /** Build the payload from the call. Typed by `emitsSignal`. */
      readonly payload: (call: { input: unknown; output: unknown }) => unknown;
    };

/** Who may call a procedure. See {@link ProcedureMetadataBase.userType}. */
export type ProcedureUserType =
  | "anonymous"
  | "public"
  | "user"
  | "service"
  | "authenticated";

/** The `ai` variants that are an exposed tool (carry their own description). */
export type AiExposedTool = AiReadTool | AiWriteTool;
/** The `ai` variants that are NOT a described tool; `docs` must then explain the endpoint. */
export type AiNotATool = Exclude<AiProcedureExposure, AiExposedTool>;

/** Whether a procedure is read (`useQuery`, REST `GET`) or write (`useMutation`, REST `POST`). */
export type ProcedureOperationType = "query" | "mutation";

/**
 * The documentation / AI / operation half of a procedure's metadata as you
 * WRITE it into `proc({...})`, discriminated so the compiler enforces what
 * `check:ai-exposure` and `check:api-docs` used to check for presence:
 *
 * - `public` / `authenticated` / `user` with a read tool: `ai` is the whole
 *   story; the operation is `query`. The only override is
 *   `operationType: "mutation"` for a read-effect POST (a validate / test call
 *   that must not be cached or retried like a query).
 * - ... with a `mutate` / `destructive` tool: the operation is always `mutation`
 *   (setting `operationType` is a type error).
 * - ... with `exclude` / `handTool`: no effect to derive from, so
 *   `operationType` is REQUIRED, and `docs` explains the endpoint.
 * - `service` / `anonymous`: never exposed as AI tools (no `ai`); `operationType`
 *   and `docs` are REQUIRED.
 *
 * The checks keep validating CONTENT (non-empty reasons, summary length, em
 * dashes), which a type cannot express.
 */
export type ProcedureExposure =
  | {
      userType: "public" | "authenticated" | "user";
      ai: AiReadTool;
      docs?: ProcedureDocs;
      operationType?: "mutation";
    }
  | {
      userType: "public" | "authenticated" | "user";
      ai: AiWriteTool;
      docs?: ProcedureDocs;
      operationType?: undefined;
    }
  | {
      userType: "public" | "authenticated" | "user";
      ai: AiNotATool;
      docs: ProcedureDocs;
      operationType: ProcedureOperationType;
    }
  | {
      userType: "anonymous" | "service";
      ai?: undefined;
      docs: ProcedureDocs;
      operationType: ProcedureOperationType;
    };

/** `ProcedureExposure` with the operation resolved (what `meta` holds at runtime). */
type ResolvedExposure<T> = T extends unknown
  ? Omit<T, "operationType"> & { operationType: ProcedureOperationType }
  : never;

/** What you pass to `proc()`: {@link ProcedureMetadataBase} plus {@link ProcedureExposure}. */
export type ProcedureMetaInput = ProcedureMetadataBase & ProcedureExposure;

/**
 * Full procedure metadata as stored on the contract procedure and read by every
 * consumer (REST verb, SDK, api-docs, AI projection, audit, frontend hooks):
 * `proc()` resolves `operationType` from `ai.effect`, so it is always present.
 */
export type ProcedureMetadata = ProcedureMetadataBase &
  ResolvedExposure<ProcedureExposure>;

/** The operation a `proc()` input resolves to (see {@link ProcedureExposure}). */
export type DerivedOperationType<TMeta> = TMeta extends {
  operationType: infer Explicit extends ProcedureOperationType;
}
  ? Explicit
  : TMeta extends { ai: { effect: "read" } }
    ? "query"
    : "mutation";

/** The stored metadata type of a `proc()` input. */
export type ResolvedProcedureMeta<TMeta> = Omit<TMeta, "operationType"> & {
  operationType: DerivedOperationType<TMeta>;
};

/**
 * Structured, human-facing documentation of one procedure. Write it in words a
 * person integrating against the API would use. Everything is optional except
 * `summary`; unset fields fall back to what the platform can derive (the
 * `ai.description`, the effect kind, `deletes`, pagination fields in the
 * schema). Never describe behavior the handler does not have.
 */
export interface ProcedureDocs {
  /** One line, imperative or noun phrase, no trailing period needed ("List the systems"). */
  summary: string;
  /**
   * Longer markdown: when to use it, how it relates to sibling endpoints,
   * where to get the ids it needs. May use `{{tool:<name>}}` placeholders;
   * they render as the endpoint name.
   */
  description?: string;
  /**
   * What a successful call changes beyond its own record: notifications sent,
   * events or automation triggers fired, cache invalidation, async jobs queued,
   * team grants written or removed. One short sentence each.
   */
  sideEffects?: string[];
  /** Usage notes: pagination, size limits, ordering, idempotency, requirements. */
  notes?: string[];
  /** Errors beyond the standard ones, with when they occur. */
  errors?: ProcedureDocsError[];
  /**
   * Whether repeating the identical call has the same effect as one call.
   * Reads are always idempotent; set it on mutations (true for "set", false
   * for "create"). Unset on a mutation is documented as "not guaranteed".
   */
  idempotent?: boolean;
  /** Worked request/response examples (JSON-serializable). */
  examples?: ProcedureDocsExample[];
}

/** An error a procedure can return, documented next to its summary. */
export interface ProcedureDocsError {
  /** oRPC error code, e.g. `NOT_FOUND`, `CONFLICT`, `PRECONDITION_FAILED`. */
  code: string;
  /** When it is returned and what to do. */
  when: string;
}

/** A worked example of one call. */
export interface ProcedureDocsExample {
  title: string;
  input?: unknown;
  output?: unknown;
}

/** See {@link ProcedureMetadata.deletes}. */
export type DeletesDeclaration = {
  /** Qualified resource type, e.g. `incident.incident`. */
  resourceType: ResourceType;
} & ({ idParam: string; resultsKey?: undefined } | { resultsKey: string; idParam?: undefined });

export interface ProcedureDeprecation {
  /** Release the deprecation shipped in, e.g. `"1.4.0"`. */
  since: string;
  /** Contract version / release the procedure will be removed in, e.g. `"v2"`. */
  removeIn?: string;
  /** What to call instead, e.g. `"catalog.listSystems"`. */
  use?: string;
}

/** One-line human text for a deprecation, shared by docs, SDK and AI. */
export function describeDeprecation({
  deprecated,
}: {
  deprecated: ProcedureDeprecation;
}): string {
  const head = deprecated.removeIn
    ? `Deprecated since ${deprecated.since}, will be removed in ${deprecated.removeIn}`
    : `Deprecated since ${deprecated.since}`;
  return deprecated.use
    ? `${head}. Use ${deprecated.use} instead.`
    : `${head}.`;
}
