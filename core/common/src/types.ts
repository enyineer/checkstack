// =============================================================================
// RPC PROCEDURE METADATA
// =============================================================================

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
 * Qualifies a resource type with the plugin namespace.
 * @param pluginId - The plugin identifier
 * @param resourceType - The unqualified resource type
 * @returns Qualified resource type (e.g., "catalog.system")
 */
export function qualifyResourceType(
  pluginId: string,
  resourceType: string,
): string {
  // If already qualified (contains a dot), return as-is
  if (resourceType.includes(".")) return resourceType;
  return `${pluginId}.${resourceType}`;
}

/** How an AI tool changes state. Required on every exposed procedure, never inferred. */
export type AiToolEffectKind = "read" | "mutate" | "destructive";

/** Transports an AI tool can be offered over. */
export type AiTransport = "chat" | "mcp" | "automation";

/**
 * Contract-level AI exposure of a procedure. Every procedure with a `public`,
 * `authenticated` or `user` userType MUST declare one of the three variants
 * (enforced by `bun run check:ai-exposure`).
 */
export type AiProcedureExposure =
  | {
      /** REQUIRED, never inferred from operationType. */
      effect: AiToolEffectKind;
      /** Model-facing description: what it does, when to use it, how to get the ids it needs. May use `{{tool:<name>}}` placeholders. */
      description: string;
      /** Optional tool-name override; default `<pluginId>.<procedureKey>`. */
      name?: string;
      /** Optional transport restriction; default all transports. */
      transports?: AiTransport[];
      /** Always offered to chat/headless agents without discovery (keep this set small). */
      core?: boolean;
      /** Optional pure, defensive model-facing lean projection of the output (return input unchanged on unexpected shape). */
      projectResult?: (output: unknown) => unknown;
    }
  | {
      /** Deliberately not a tool. The reason is REQUIRED and specific. */
      exclude: string;
    }
  | {
      /** A hand-authored tool (registered via aiToolExtensionPoint) covers this procedure. */
      coveredBy: string;
    };

/**
 * Metadata interface for RPC procedures.
 * Used by contracts to define auth requirements and by backend middleware to enforce them.
 *
 * @example
 * const contract = {
 *   getItems: baseContractBuilder
 *     .meta({
 *       userType: "user",
 *       access: [myPluginAccess.items.read]
 *     })
 *     .output(z.array(ItemSchema)),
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
   * Operation type for TanStack Query integration.
   * - "query": Read-only operation, uses useQuery hook
   * - "mutation": Write operation, uses useMutation hook
   *
   * This is REQUIRED for all procedures to enable type-safe frontend hooks.
   */
  operationType: "query" | "mutation";

  /**
   * Unified access rules combining access rules and resource-level access control.
   * Each rule specifies the access rule ID, access level, and optional instance-level checks.
   *
   * User must satisfy ALL rules (AND logic).
   *
   * @example
   * ```typescript
   * access: [catalogAccess.systems.read]
   * access: [catalogAccess.systems.manage]
   * access: [catalogAccess.groups.manage, catalogAccess.systems.manage] // Both required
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
   *   operationType: "query",
   *   access: [incidentAccess.incident.read],
   *   instanceAccess: { by: "parent", type: catalogResourceTypes.system, idParam: "systemId" },
   * })
   *
   * // Bulk read keyed by system id
   * getBulkIncidentsForSystems: proc({
   *   userType: "public",
   *   operationType: "query",
   *   access: [incidentAccess.incident.read],
   *   instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, key: "incidents" },
   * })
   * ```
   */
  instanceAccess?: InstanceAccess;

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
   *   operationType: "mutation",
   *   access: [incidentAccess.incident.manage],
   *   instanceAccess: { by: "id", param: "id" },
   *   deletes: { resourceType: incidentResourceTypes.incident, idParam: "id" },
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
   *   operationType: "mutation",
   *   access: [catalogAccess.system.manage],
   *   gitops: { kind: "System", idParam: "id" },
   * })
   * ```
   */
  gitops?: GitOpsLockDeclaration;
}

/** See {@link ProcedureMetadata.gitops}. */
export interface GitOpsLockDeclaration {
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

/** The `ai` variant that is an exposed tool (carries its own description). */
export type AiExposedTool = Extract<AiProcedureExposure, { effect: AiToolEffectKind }>;
/** The `ai` variants that are NOT a described tool; `docs` must then explain the endpoint. */
export type AiNotATool = Exclude<AiProcedureExposure, AiExposedTool>;

/**
 * The documentation / AI half of a procedure's metadata, discriminated on
 * `userType` so the compiler enforces what `check:ai-exposure` and
 * `check:api-docs` used to check for presence:
 *
 * - `public` / `authenticated` / `user`: `ai` is REQUIRED (an exposed tool, an
 *   `exclude` with a reason, or `coveredBy`). `docs` is optional when `ai`
 *   describes the tool (the summary derives from it) and REQUIRED otherwise.
 * - `service` / `anonymous`: never exposed as AI tools (no `ai`), `docs` is
 *   REQUIRED.
 *
 * The checks keep validating CONTENT (non-empty reasons, summary length, em
 * dashes, effect vs operationType), which a type cannot express.
 */
export type ProcedureExposure =
  | {
      userType: "public" | "authenticated" | "user";
      ai: AiExposedTool;
      docs?: ProcedureDocs;
    }
  | {
      userType: "public" | "authenticated" | "user";
      ai: AiNotATool;
      docs: ProcedureDocs;
    }
  | {
      userType: "anonymous" | "service";
      ai?: undefined;
      docs: ProcedureDocs;
    };

/**
 * Full procedure metadata: {@link ProcedureMetadataBase} plus the
 * {@link ProcedureExposure} requirement for the declared `userType`.
 */
export type ProcedureMetadata = ProcedureMetadataBase & ProcedureExposure;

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
