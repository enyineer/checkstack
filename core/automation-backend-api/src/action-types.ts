/**
 * Action / Trigger / Artifact-Type definition contracts.
 *
 * Plugins contribute to the automation platform by implementing these
 * interfaces and registering them through the corresponding extension
 * points (see `extension-points.ts`). All backend-only types live here;
 * frontend code uses the zod schemas exported from
 * `@checkstack/automation-common`.
 */
import { z } from "zod";
import { type RpcClient, type ServiceRef } from "@checkstack/backend-api";
import {
  artifactTypeId,
  type AccessRule,
  type Actor,
  type ArtifactTypeId,
  type EntityKind,
  type PluginIcon,
  type RegistryDefinition,
  type Text,
  Versioned,
  type Hook,
  type Logger,
} from "@checkstack/common";
import type {
  TriggerOutcomeInfo,
  TriggerPickerGroup,
  TriggerSubjectProvision,
} from "@checkstack/automation-common";
import type { EntityType } from "./entity/entity-type";
import type { RunAsAccess, RunAsRequirement } from "./run-as-access";

/** A value or a promise of it. */
export type MaybePromise<T> = T | Promise<T>;

// ─── Artifact types ────────────────────────────────────────────────────────

/** The field names of `T` whose value is a string (an entity id). */
export type StringFieldOf<T> = {
  [K in keyof T]-?: T[K] extends string ? K : never;
}[keyof T] &
  string;

/**
 * How an artifact type closes on its own, tied to the owning plugin's
 * reactive entity: the artifact's `idField` holds the entity id, and the
 * artifact closes when `isClosed` says the entity's state (null: the entity
 * is gone) is final. Typed from the artifact schema (`idField` must be one of
 * its string fields) and the entity type (`isClosed` receives its state).
 */
export interface ArtifactClosesWhen<T, TState extends Record<string, unknown>> {
  /** The entity type (from `defineEntityType`) whose changes close the artifact. */
  entity: EntityType<TState>;
  /** The artifact data field holding that entity's id. */
  idField: StringFieldOf<T>;
  /** One sentence for the editor and agents, e.g. "when the incident is resolved". */
  description: Text;
  /** Whether this entity state means the artifact is done. `null`: the entity was deleted. */
  isClosed(state: TState | null): boolean;
}

/**
 * The erased lifecycle a registered artifact type carries (what the engine
 * and the entity-change closer read). Built only by {@link defineArtifactType}
 * from a typed {@link ArtifactClosesWhen}; `isClosed` validates the raw state
 * against the entity's schema before the typed predicate sees it.
 */
export interface ArtifactLifecycle {
  readonly entityKind: EntityKind;
  readonly idField: string;
  readonly description: Text;
  /** Raw entity state (e.g. from a change event or a `read`); `null` = gone. */
  isClosed(state: Record<string, unknown> | null): boolean;
}

/**
 * The lifecycle-entity marker stored with an artifact of a lifecycle type:
 * `<entity kind>:<entity id>`. A set-based close on an entity change is one
 * indexed `UPDATE ... WHERE lifecycle_entity = $marker`.
 */
export function lifecycleEntityMarker({
  entityKind,
  entityId,
}: {
  entityKind: string;
  entityId: string;
}): string {
  return `${entityKind}:${entityId}`;
}

/**
 * The lifecycle marker of one artifact's data, or null when its type has no
 * lifecycle or the id field is not a non-empty string.
 */
export function lifecycleEntityOf({
  lifecycle,
  data,
}: {
  lifecycle: ArtifactLifecycle | undefined;
  data: Record<string, unknown>;
}): string | null {
  if (!lifecycle) return null;
  const id = data[lifecycle.idField];
  return typeof id === "string" && id.length > 0
    ? lifecycleEntityMarker({ entityKind: lifecycle.entityKind, entityId: id })
    : null;
}

/**
 * Definition of an artifact type. Plugins register these so their actions
 * can declare `produces` / `consumes` against a typed schema rather than
 * an opaque blob.
 *
 * The `data` field of an artifact is validated against this schema before
 * persistence.
 *
 * @template T — the runtime shape of the artifact `data`.
 */
export interface ArtifactTypeDefinition<T = unknown> {
  /** Local id; namespaced on registration to `{pluginId}.{id}`. */
  id: ArtifactTypeId;
  /** Name for UI listings. */
  label: Text;
  description?: Text;
  icon?: PluginIcon;
  /**
   * The artifact's `data` payload as a {@link Versioned} schema. Artifact rows
   * are persisted and stamped with the version they were written at; a row
   * older than the current version is migrated when an action consumes it.
   */
  schema: Versioned<T>;
  /**
   * How an artifact of this type closes on its own (erased; declare it
   * typed through {@link defineArtifactType}'s `closesWhen`). Absent: the
   * artifact closes only through a `close_artifact` step.
   */
  lifecycle?: ArtifactLifecycle;
}

/**
 * Define an artifact type. The returned object is what an action's `produces`
 * / `consumes` reference and what the plugin registers, so the id string is
 * written exactly once, here.
 *
 * `closesWhen` ties the artifact to the owning plugin's entity: e.g. the
 * incident artifact closes when that incident resolves. `idField` is checked
 * against the artifact schema and `isClosed` is typed from the entity state.
 */
export function defineArtifactType<
  T,
  TState extends Record<string, unknown> = Record<string, never>,
>({
  id,
  label,
  description,
  icon,
  schema,
  closesWhen,
}: {
  id: string;
  label: Text;
  description?: Text;
  icon?: PluginIcon;
  /**
   * A zod schema (version 1) or a {@link Versioned} schema with its migration
   * chain. Change a shipped artifact shape by bumping the version and adding a
   * migration, never by editing the schema in place.
   */
  schema: z.ZodType<T> | Versioned<T>;
  closesWhen?: ArtifactClosesWhen<NoInfer<T>, TState>;
}): ArtifactTypeDefinition<T> {
  return {
    id: artifactTypeId(id),
    label,
    description,
    ...(icon === undefined ? {} : { icon }),
    schema: isVersioned(schema)
      ? schema
      : new Versioned<T>({ version: 1, schema }),
    ...(closesWhen ? { lifecycle: eraseClosesWhen(closesWhen) } : {}),
  };
}

function eraseClosesWhen<T, TState extends Record<string, unknown>>(
  closesWhen: ArtifactClosesWhen<T, TState>,
): ArtifactLifecycle {
  const { entity, idField, description } = closesWhen;
  return {
    entityKind: entity.kind,
    idField,
    description,
    isClosed: (state) => {
      if (state === null) return closesWhen.isClosed(null);
      // The state crossed the event bus or came from a plugin read: parse it
      // against the entity's schema, never cast. A state the schema rejects
      // keeps the artifact open (fail-safe: nothing closes on bad data).
      const parsed = entity.state.safeParse(state);
      return parsed.success ? closesWhen.isClosed(parsed.data) : false;
    },
  };
}

/**
 * Read an upstream artifact an action declared in `consumes`, typed from the
 * artifact type's own schema. The stored value is validated against that
 * schema (it was written by another step and read back from storage), so a
 * value that does not match is treated as "not found" rather than trusted.
 */
export function readConsumedArtifact<T>({
  consumedArtifacts,
  type,
}: {
  consumedArtifacts: Record<string, unknown>;
  type: ArtifactTypeDefinition<T>;
}): T | undefined {
  const raw = consumedArtifacts[type.id];
  if (raw === undefined || raw === null) return undefined;
  // The engine already migrated the stored row to the current version; this
  // validates it once more against the type's schema.
  const parsed = type.schema.safeValidate(raw);
  return parsed.success ? parsed.data : undefined;
}

function isVersioned<T>(
  value: z.ZodType<T> | Versioned<T>,
): value is Versioned<T> {
  return value instanceof Versioned;
}

export interface RegisteredArtifactType<
  T = unknown,
> extends ArtifactTypeDefinition<T> {
  /** Fully qualified id (`{pluginId}.{id}`). */
  qualifiedId: string;
  ownerPluginId: string;
  /** JSON Schema view of `schema` for UI consumption. */
  jsonSchema: Record<string, unknown>;
}

// ─── Triggers ──────────────────────────────────────────────────────────────

/**
 * Optional setup callback used by non-hook triggers (cron, interval,
 * polling templates). The trigger registers its own listening mechanism
 * (queue scheduled jobs, intervals, etc.) and calls `fire` when it should
 * emit an event into the dispatch engine.
 *
 * It runs on EVERY instance for every enabled automation that uses the trigger:
 * at boot, and again when the automation changes. Make it idempotent, and start
 * a schedule with a fixed `jobId`, so N instances share one.
 *
 * Returns a cleanup function, see {@link TriggerTeardown}.
 */
export type TriggerSetupFn<TPayload, TConfig> = (params: {
  /** Per-automation trigger config (e.g. cron pattern). */
  config: TConfig;
  /** Stable identity of the automation + trigger combination this setup is for. */
  identity: {
    automationId: string;
    triggerId: string;
  };
  /**
   * Fire the trigger for THIS automation (others that use the same trigger do
   * not run), if it is still enabled. (Declared as a
   * method so a typed setup stays assignable to the registry's erased form.)
   */
  fire(payload: TPayload): Promise<void>;
  logger: Logger;
}) => Promise<TriggerTeardown>;

/**
 * Cleanup callback returned by `setup`.
 *
 * - `"removed"`: the automation was disabled, deleted, or its trigger changed (a
 *   new `setup` follows then). Runs on every instance; release everything.
 * - `"shutdown"`: only this instance stops. Release what belongs to the process
 *   (timers, sockets) and leave shared state alone: canceling a recurring job
 *   here would stop it for the whole cluster.
 */
export type TriggerTeardown = (args: {
  reason: "removed" | "shutdown";
}) => Promise<void>;

/**
 * Trigger definition. A plugin describes an event the platform can react
 * to. Two flavors:
 *
 *   - **Hook-backed:** provide a `hook` reference. The automation backend
 *     subscribes via `onHook` in work-queue mode and routes each emission
 *     through `fire` for any automation that selected this trigger.
 *   - **Setup-backed:** provide `setup` (and optional versioned `config`). The
 *     automation backend invokes `setup` per-automation; the trigger
 *     manages its own emission mechanism (cron schedule, interval, etc.).
 *
 * Exactly one of `hook` / `setup` should be set. Setting neither means
 * the trigger can only be fired through `manualRun`.
 */
export interface TriggerDefinition<
  TPayload = unknown,
  TConfig = void,
> extends Omit<RegistryDefinition<TConfig>, "config"> {
  /** Local id; namespaced on registration to `{pluginId}.{id}`. */
  id: string;
  /** UI grouping heading in the pickers: the domain it belongs to ("Health", "Incidents"). Required. */
  category: string;
  /**
   * Where the editor's trigger picker lists this trigger (surfaced as
   * `TriggerInfo.pickerGroup`): `"outcomes"` for a moment users care about
   * (e.g. "Problem opened"), listed next to the purpose-specific outcomes;
   * `"events"` (the default) under the advanced, generic events. Outcome
   * triggers are always listed with the outcomes, whatever this says. UI hint
   * only, no runtime behavior.
   */
  pickerGroup?: TriggerPickerGroup;
  /**
   * Former QUALIFIED ids (`<pluginId>.<id>`) of this trigger, kept so a stored
   * automation, wait or run that names the old id still resolves after a
   * rename or a move to another plugin. Ids are persisted, so a rename is an
   * alias plus a data migration, never a silent change.
   */
  aliases?: readonly string[];

  /**
   * The trigger's payload: a zod schema (version 1) or a {@link Versioned}
   * schema with its migration chain. The payload is persisted with runs and
   * dwell timers, stamped with the version it was written at; a snapshot older
   * than the current version is migrated before a dwell fires or a run is
   * replayed. Bump the version (and add a migration) instead of editing a
   * shipped payload shape in place.
   */
  payloadSchema: z.ZodType<TPayload> | Versioned<TPayload>;
  /**
   * Optional versioned config. Required when `setup` is provided and the
   * trigger needs per-automation configuration (e.g. cron pattern).
   *
   * Versioned (parallel to {@link ActionDefinition.config}) so a stored
   * trigger config survives schema evolution: removed/renamed fields are
   * migrated away on read instead of erroring in the editor. The
   * underlying zod schema is still reachable via `config.schema` for
   * docs / JSON-schema generation.
   */
  config?: Versioned<TConfig>;

  /**
   * Extract a durable lookup key from the payload — typically the entity
   * id this trigger is "about" (e.g. `incidentId` for incident triggers,
   * `systemId` for system triggers).
   *
   * Used to scope artifact lookups and to match `wait_for_trigger` waits
   * to the right incoming event.
   */
  contextKey?(args: { payload: TPayload }): MaybePromise<string | undefined>;

  /**
   * Human label for the dimension `contextKey` extracts (e.g. `"system"` for
   * a `systemId` key). Purely a UI hint — surfaced to the editor (via
   * `TriggerInfo.contextKeyLabel`) so the window gate's "Partition by" field
   * can show the default partition ("Leave blank to count per system"). No
   * runtime behavior. Omit when the trigger has no `contextKey` (the UI then
   * shows "per automation").
   */
  contextKeyLabel?: Text;

  /**
   * Override how many systems a run started by this trigger is about (the
   * run's subject, "This run's system"). Normally DERIVED from the payload
   * schema: every field marked `entityRef("catalog.system")` (single or
   * array) feeds the subject, so a trigger provides a subject simply by
   * marking its system field. Set this only when the derived cardinality is
   * wrong, e.g. an outcome whose anchor is an array that always holds one
   * system. Never set it to claim a subject the payload does not carry.
   */
  providesSubject?: "one" | "many";

  /**
   * Fully-qualified integration provider id (e.g. `integration-jira.jira`)
   * whose connection store + option resolvers back this trigger's config
   * dropdowns (`x-options-resolver` fields such as a connection or project
   * picker). Mirrors {@link ActionDefinition.connectionProviderId}. Omit for
   * triggers without connection-scoped config.
   */
  connectionProviderId?: QualifiedProviderId;

  /**
   * Hook-backed flavor. The payload type is taken from `payloadSchema` (the
   * documented contract), so the hook's emitted payload must be assignable to
   * it: a hook that emits a different shape than the trigger documents does
   * not compile.
   */
  hook?: Hook<NoInfer<TPayload>>;
  /** Setup-backed flavor. */
  setup?(
    params: Parameters<TriggerSetupFn<TPayload, TConfig>>[0],
  ): Promise<TriggerTeardown>;

  /**
   * Optional structured config gate for hook-backed triggers. When set,
   * the trigger fan-in calls this with the incoming payload + the
   * per-automation trigger `config` BEFORE starting a run; a `false`
   * result skips the firing for that automation (in addition to, and
   * before, the operator's template `filter`).
   *
   * Used by structured triggers like `numeric_state` whose firing depends
   * on typed config (`field` / `above` / `below`) rather than a
   * hand-written filter expression. Keep it cheap: it runs for every
   * firing of every automation that selected this trigger. May be async.
   */
  evaluateConfig?(args: {
    payload: TPayload;
    config: TConfig;
  }): MaybePromise<boolean>;

  /**
   * Optional rules on this trigger's `config` that its schema cannot express.
   * Runs when an automation is SAVED (editor, API, AI, GitOps), after the
   * schema passed; every issue refuses the save with its path inside `config`.
   * Return one for a config that would never fire. Pure + synchronous.
   */
  validateConfig?(args: { config: TConfig }): ReadonlyArray<{
    path: ReadonlyArray<string | number>;
    message: string;
  }>;

  /**
   * Optional per-automation payload projection for hook-backed triggers.
   * Runs right after `evaluateConfig` passed, with the same payload + this
   * automation's trigger `config`, and its result becomes the run's
   * `trigger.payload`. Use it when part of the payload depends on the
   * automation's own config - e.g. a lifecycle trigger that reports whether
   * the change made the issue start or stop matching THIS automation's
   * filter. The result must still satisfy `payloadSchema` (declare the added
   * fields there so the editor offers them). Keep it cheap; it may be async.
   */
  projectPayload?(args: {
    payload: TPayload;
    config: TConfig;
  }): MaybePromise<TPayload>;

  /**
   * Access rules the automation's `runAs` service account must hold for this
   * trigger to start (or resume) a run, like
   * {@link ActionDefinition.requiredAccessRules}. Declare them when the payload
   * comes from a source with an access rule of its own, such as the issues an
   * integration connection reads. Checked when the automation is saved and
   * again for every event.
   */
  requiredAccessRules?: readonly AccessRule[];

  /**
   * What the service account must be allowed to read before an event reaches a
   * run: the objects the payload tells something about. An event about an
   * object it may not read starts and resumes nothing.
   *
   * Without it, every `entityRef("catalog.system")` in the payload must be
   * readable. An event fired by an entity change additionally needs what the
   * entity declares (`readRequires` of `defineEntityType`). Declare it when the
   * payload names systems without that marker, or other guarded objects; the
   * declaration replaces the default.
   */
  reads?(args: { payload: TPayload }): readonly RunAsRequirement[];

  /**
   * The payload as this service account may see it, for a payload that carries
   * more than `reads` asks for: entries of a summary about objects it may not
   * read, or detail that needs a higher rule. Runs after `projectPayload`, and
   * its result is all the run, its filter and its conditions ever get. Let a
   * failed access read throw: the event is then delivered again.
   */
  visiblePayload?(args: {
    payload: TPayload;
    runAsAccess: RunAsAccess;
  }): MaybePromise<TPayload>;

  /**
   * The entity kind whose changes fire this trigger; `contextKey` is then the
   * id of the entity. Set by `defineEntityTrigger`, not by plugins.
   */
  entityKind?: string;

  /**
   * Whether what an entity-driven trigger is about is (still) true of the
   * entity in `state`. Not set by plugins directly; declare it on
   * `defineEntityTrigger`.
   */
  stillHolds?(args: {
    state: Record<string, unknown>;
    payload: TPayload;
  }): boolean;
  /**
   * Set when the trigger is a compiled OUTCOME (see
   * `outcomes/outcome-compiler.ts`): the dispatch gate then decides firing
   * from the trigger's `target` / `behavior` instead of `evaluateConfig`.
   * Not set by plugins directly; register an outcome instead.
   */
  outcome?: TriggerOutcomeDescriptor;
}

/**
 * Marks a trigger definition that went through {@link defineTrigger}. The
 * trigger registry and extension point only accept a definition carrying it,
 * so every trigger is type-checked with its full payload and config generics
 * before it is erased for storage.
 */
export const DEFINED_TRIGGER = "use defineTrigger()";

/** A trigger definition checked by {@link defineTrigger}, generics kept. */
export type DefinedTriggerOf<TPayload, TConfig> = TriggerDefinition<
  TPayload,
  TConfig
> & { readonly [DEFINED_TRIGGER]: true };

/**
 * The erased form the trigger registry stores. A `DefinedTriggerOf<P, C>` is
 * assignable to it (the callbacks are declared as methods); nothing else is.
 */
export type DefinedTrigger = DefinedTriggerOf<unknown, unknown>;

/**
 * Define an automation trigger. THE way to declare one: the payload type is
 * inferred from `payloadSchema` (and the `hook`, `contextKey`, `setup`,
 * `evaluateConfig` and `projectPayload` callbacks are checked against it), the
 * config type from `config`. The result is what `automationTriggerExtensionPoint`
 * and the trigger registry accept.
 */
export function defineTrigger<TPayload, TConfig = void>(
  definition: TriggerDefinition<TPayload, TConfig>,
): DefinedTriggerOf<TPayload, TConfig> {
  return { ...definition, [DEFINED_TRIGGER]: true };
}

/**
 * The zod schema of a trigger's payload (the current version's shape), whether
 * the definition declared a bare zod schema or a `Versioned` one.
 */
export function triggerPayloadSchema<TPayload>({
  trigger,
}: {
  trigger: Pick<TriggerDefinition<TPayload, unknown>, "payloadSchema">;
}): z.ZodType<TPayload> {
  const schema = trigger.payloadSchema;
  return schema instanceof Versioned ? schema.schema : schema;
}

/**
 * The `TriggerInfo.outcome` wire shape plus what save-time validation needs
 * to know about the outcome without the registry.
 */
export type TriggerOutcomeDescriptor = TriggerOutcomeInfo & {
  /** True when the outcome supports `first` / `all` (state + `instancesFor`). */
  supportsAggregate: boolean;
};

export interface RegisteredTrigger<
  TPayload = unknown,
  TConfig = unknown,
> extends Omit<TriggerDefinition<TPayload, TConfig>, "payloadSchema"> {
  /** The payload's zod schema (the current version's shape). */
  payloadSchema: z.ZodType<TPayload>;
  /** The payload with its version and migration chain (version 1 for a bare zod schema). */
  payloadVersioned: Versioned<TPayload>;
  /** Current payload schema version. */
  payloadVersion: number;
  qualifiedId: string;
  ownerPluginId: string;
  payloadJsonSchema: Record<string, unknown>;
  configJsonSchema?: Record<string, unknown>;
  /**
   * Whether runs of this trigger have a subject: derived from the payload
   * schema's `entityRef("catalog.system")` fields, or the definition's
   * override. See `resolveRunSubject`.
   */
  subjectProvision: TriggerSubjectProvision;
}

// ─── Actions ───────────────────────────────────────────────────────────────

/** What a dry run reports instead of performing the action. */
export interface DryRunReport {
  /** One or two sentences: what would happen if the step ran for real. */
  summary: string;
  /**
   * The exact request, payload or entity diff that would be sent or written
   * (secrets redacted). Omit for steps with nothing structured to show.
   */
  payload?: unknown;
}

/**
 * Result returned by an action's `execute` callback.
 *
 * - `success: true` and an optional `artifact` means the action did its
 *   job; the platform persists the artifact (typed against the declared
 *   `produces` schema) and continues dispatch.
 * - `success: false` triggers either a halt or, if the action has
 *   `continue_on_error: true`, logged-and-skipped behavior.
 * - `ok: false` with `retryAfterMs` runs `execute` AGAIN after that time: the
 *   run waits meanwhile, for at most one hour, and the step is tried again at
 *   most three times before it fails. Set it only when repeating the action is
 *   safe. An `error` with `retryable: false` fails the step at once.
 */
export interface ActionResult<TArtifact = unknown> {
  ok: boolean;
  /**
   * Only set by an action's `dryRun`: a readable summary of what `execute`
   * would do plus the exact payload/request/diff it would send. Surfaced by the
   * editor's "Test this step" panel and the assistant. Build it with
   * `dryRunPlan` / `dryRunProblems` from `dry-run.ts`.
   */
  dryRun?: DryRunReport;
  /** Produced artifact data; validated against the action's `produces` type. */
  artifact?: TArtifact;
  /**
   * Explicit key for the produced artifact (what it is about), when the
   * default is wrong. Default: the run's system when the run is about
   * exactly one, else the run's context key, else none. `find_artifact` and
   * `listArtifacts` filter by it.
   */
  artifactKey?: string;
  /**
   * More artifacts this action produced, beyond the primary `artifact`. Each
   * names its type (one of the action's `alsoProduces`), so an action can open
   * an issue AND a comment. Build with {@link producedArtifact}.
   */
  artifacts?: ReadonlyArray<ProducedArtifact>;
  /** External system identifier — exposed in run-step logs for audit. */
  externalId?: string;
  /** Link to the external object (an issue URL, a message permalink). */
  externalUrl?: string;
  /**
   * Why the action failed. A bare string is the message; use the object form to
   * add a stable `code` and a `retryable` hint for run history and retries.
   */
  error?: string | ActionError;
  retryAfterMs?: number;
}

/** A structured action failure. */
export interface ActionError {
  message: string;
  /** Stable machine-readable code, e.g. `jira.rate_limited`. */
  code?: string;
  /** Whether running the step again may succeed. */
  retryable?: boolean;
}

/** The human message of an action's `error` (string or structured). */
export function actionErrorMessage({
  error,
}: {
  error: string | ActionError | undefined;
}): string | undefined {
  return typeof error === "string" ? error : error?.message;
}

/** One artifact an action produced next to its primary one. */
export interface ProducedArtifact {
  type: ArtifactTypeDefinition<unknown>;
  data: unknown;
  /** Explicit artifact key, like {@link ActionResult.artifactKey}. */
  key?: string;
}

/**
 * Build a {@link ProducedArtifact}: `data` is checked against the type's own
 * schema type at compile time.
 */
export function producedArtifact<T>({
  type,
  data,
  key,
}: {
  type: ArtifactTypeDefinition<T>;
  data: NoInfer<T>;
  key?: string;
}): ProducedArtifact {
  return { type, data, ...(key === undefined ? {} : { key }) };
}

/**
 * The full run scope handed to an action's `execute`, mirroring the
 * shape the dispatch engine exposes to `{{ }}` template rendering. Lets
 * broad-context actions (notably the script actions) build a typed
 * `context` object or flatten the scope into shell env vars, without
 * having to declare every artifact type in `consumes`.
 *
 * Distinct from {@link ActionExecutionContext.consumedArtifacts}, which
 * is the narrow, explicitly-declared `consumes` subset.
 */
export interface ActionRunScope {
  /** The trigger that started this run, plus its raw payload. */
  trigger: {
    /**
     * The id of the specific trigger declaration that fired. Distinguishes
     * triggers within an automation - including two triggers on the same
     * `event` - so scripts/templates can branch on which one fired.
     */
    id: string;
    /** Fully-qualified trigger event id (e.g. `incident.created`). */
    event: string;
    /** Who/what caused the event (system, user, application, or service). */
    actor: Actor;
    /** Trigger payload exactly as emitted. */
    payload: Record<string, unknown>;
  };
  /**
   * Artifacts produced by upstream actions in this run, keyed by artifact
   * type (`jira.issue`) and, when the producing action set an `id`, by
   * that id too.
   */
  artifacts: Record<string, unknown>;
  /** Variables declared upstream via `variables` actions. */
  vars: Record<string, unknown>;
  /**
   * Present only when the action runs inside a `repeat` block: the
   * current iteration index and (for `for_each`) the current item.
   */
  repeat?: { index: number; item?: unknown };
}

/**
 * Execution context handed to an action's `execute` callback.
 *
 * `config` is already rendered — any `{{ }}` interpolation in the source
 * automation has been resolved against the run scope before this call.
 * Note: fields flagged as native-code editors (`x-editor-types` of
 * `shell` / `typescript` / `javascript`) are passed through verbatim and
 * are NOT template-rendered — script actions read run data from `scope`
 * (TS `context`) or injected env vars (shell), not from `{{ }}`.
 *
 * `consumedArtifacts` is the dispatch engine's resolution of upstream
 * artifacts the action declared in `consumes`. Lookup is by artifact type
 * within the current run's scope (`(automationId, contextKey, type)`).
 */
export interface ActionExecutionContext<TConfig = unknown> {
  /** Resolved config — templates rendered against the run scope. */
  config: TConfig;
  /**
   * Upstream artifacts the action consumes, keyed by their type
   * (`jira.issue`, `teams.message`, …). Undefined entries mean "not
   * found" — the action decides how to react.
   */
  consumedArtifacts: Record<string, unknown>;
  /**
   * Full run scope (trigger + all upstream artifacts + vars). Use this
   * for actions that need broad context (e.g. a script action building a
   * `context` object or shell env vars). Prefer `consumedArtifacts` when
   * you only need specific declared artifact types.
   *
   * Always populated by the dispatch engine at run time; optional only so
   * unit tests that exercise an action's `execute` directly may omit it.
   */
  scope?: ActionRunScope;

  /** Run identity. */
  runId: string;
  automationId: string;
  /** Durable lookup key for the current run (typically `incidentId`). */
  contextKey: string | null;
  /**
   * Id of the application (service account) this run executes as (the
   * automation's `runAs`). Actions that need the run's PRINCIPAL (e.g. the AI
   * action, to resolve which tools the service account may use) read it here.
   * Optional only so unit harnesses that exercise `execute` directly may omit
   * it; the dispatch engine always provides it.
   */
  runAs?: string | null;
  /**
   * What that service account may access. An action that writes through its own
   * plugin's service instead of `rpcClient` checks its targets with it first
   * (`runAsProblems`). The dispatch engine always
   * provides it; the checks refuse when it is missing.
   */
  runAsAccess?: RunAsAccess;

  /** Scoped logger — log lines surface in the run-detail UI. */
  logger: Logger;
  /**
   * Resolve a platform service. Mirrors the standard plugin DI pattern so
   * actions can use, e.g., the integration connection store.
   */
  getService: <T>(ref: ServiceRef<T>) => Promise<T>;
  /**
   * RPC client bound to the automation's `runAs` SERVICE ACCOUNT. Every
   * plugin procedure an action calls (`rpcClient.forPlugin(X)`) re-enters the
   * router AS THAT APPLICATION, so the original access-rule and team-scope
   * checks apply, scoped to the service account. An action MUST use this -
   * never a captured trusted service client - or it would bypass the
   * automation's bounded authorization (privilege escalation).
   */
  rpcClient: RpcClient;
}

/**
 * Action definition. Plugins register actions to expose callable work to
 * the automation editor.
 *
 * @template TConfig — per-action-invocation configuration.
 * @template TArtifact — shape of artifact this action produces, if any.
 */
/**
 * A fully-qualified integration provider id, `<pluginId>.<providerId>` (e.g.
 * `integration-jira.jira`). Build it from the provider plugin's own metadata
 * with `as const`, never a hand-written literal.
 */
export type QualifiedProviderId = `${string}.${string}`;

export interface ActionDefinition<
  TConfig = unknown,
  TArtifact = unknown,
> extends RegistryDefinition<TConfig> {
  /** Local id; namespaced on registration to `{pluginId}.{id}`. */
  id: string;
  /** UI grouping heading in the pickers: the domain it belongs to ("Health", "Incidents"). Required. */
  category: string;

  /** Per-invocation configuration schema. Versioned for safe migration. */
  config: Versioned<TConfig>;

  /**
   * The artifact type this action produces, if any: the artifact type
   * DEFINITION (from {@link defineArtifactType}), never a hand-typed id. Its
   * schema's type IS the type of `artifact` that `execute` / `dryRun` return
   * ({@link defineAction} infers `TArtifact` from it), so an action returning a
   * different shape does not compile. The registry qualifies its id with the
   * owning plugin id.
   */
  produces?: ArtifactTypeDefinition<TArtifact>;
  /**
   * Further artifact types the action may produce next to `produces`, returned
   * in `ActionResult.artifacts` (see {@link producedArtifact}).
   */
  alsoProduces?: ReadonlyArray<ArtifactTypeDefinition<unknown>>;
  /**
   * What running the action does to the outside world, for the editor, the run
   * review and agents: `read` changes nothing, `write` creates or updates,
   * `destructive` deletes or cannot be undone. Absent: unclassified.
   */
  effect?: "read" | "write" | "destructive";
  /** Longest the platform lets one execution run before failing the step. */
  timeoutMs?: number;
  /** Running the step twice with the same config has the same effect as once. */
  idempotent?: boolean;
  /** Former local ids that still resolve to this action. */
  aliases?: readonly string[];
  /**
   * The artifact types this action consumes - resolved from upstream scope
   * within the owning plugin's namespace. `consumedArtifacts` is keyed by
   * their local ids; read one typed with {@link readConsumedArtifact}.
   */
  consumes?: ReadonlyArray<ArtifactTypeDefinition<unknown>>;

  /**
   * Connection-backed actions (e.g. Jira) set this to the fully-qualified
   * integration provider id (`{pluginId}.{providerId}`) whose connection
   * store + `getConnectionOptions` resolvers supply this action's config
   * dropdowns. When present, the editor renders a connection picker and
   * bridges the action's `x-options-resolver` config fields to that
   * provider. Derive it from the provider plugin's own `pluginMetadata`
   * rather than a hardcoded string so it can't drift if the plugin is
   * renamed.
   */
  connectionProviderId?: QualifiedProviderId;

  /**
   * Access rules (fully-qualified ids) the automation's `runAs` SERVICE ACCOUNT
   * must hold for this action to execute. The dispatch engine enforces these
   * against the resolved runAs principal BEFORE calling `execute`, so an action
   * that bypasses the bounded `rpcClient` (e.g. an integration action resolving
   * credentials through a trusted service) is still gated by the runAs's
   * permissions - closing the gap where merely being able to author automations
   * would grant the ability to act on any integration. Omit for actions that
   * need no special grant (e.g. `log`, `delay`).
   *
   * The check mirrors the global-rule predicate the RPC middleware uses: a rule
   * is satisfied by an exact match or the `"*"` admin wildcard.
   */
  requiredAccessRules?: readonly AccessRule[];

  /**
   * Optional side-effect-free simulation of `execute`, used by the editor's
   * "test this step" and the assistant. Declaring it is what makes an action
   * `supportsDryRun`: it receives the same rendered context as `execute` but
   * MUST NOT change anything outside the platform (no external calls that
   * write, no notifications). Return what `execute` would have returned
   * (success, artifact) plus an explanatory `error` on failure. Actions with
   * side effects and no dry run can only be previewed (rendered inputs) or
   * executed after an explicit confirmation.
   */
  dryRun?(
    context: ActionExecutionContext<TConfig>,
  ): Promise<ActionResult<NoInfer<TArtifact>>>;

  /**
   * Run the action.
   */
  execute(
    context: ActionExecutionContext<TConfig>,
  ): Promise<ActionResult<NoInfer<TArtifact>>>;
}

/**
 * Marks an action definition that went through {@link defineAction}. The
 * action registry and extension point only accept a definition carrying it,
 * so every action is type-checked with its full config and artifact generics
 * before it is erased for storage.
 */
export const DEFINED_ACTION = "use defineAction()";

/** An action definition checked by {@link defineAction}, generics kept. */
export type DefinedActionOf<TConfig, TArtifact> = ActionDefinition<
  TConfig,
  TArtifact
> & { readonly [DEFINED_ACTION]: true };

/**
 * The erased form the action registry stores. A `DefinedActionOf<C, A>` is
 * assignable to it (the callbacks are declared as methods); nothing else is.
 */
export type DefinedAction = DefinedActionOf<unknown, unknown>;

/**
 * Define an automation action. THE way to declare one: the config type is
 * inferred from `config`, the artifact type from `produces` (an action without
 * `produces` may not return an `artifact`), and `execute` / `dryRun` are
 * checked against both. The result is what `automationActionExtensionPoint`
 * and the action registry accept, so no definition is ever cast to an erased
 * `ActionDefinition<unknown, unknown>`.
 */
export function defineAction<TConfig, TArtifact = never>(
  definition: ActionDefinition<TConfig, TArtifact>,
): DefinedActionOf<TConfig, TArtifact> {
  return { ...definition, [DEFINED_ACTION]: true };
}

export interface RegisteredAction<
  TConfig = unknown,
  TArtifact = unknown,
> extends Omit<
  ActionDefinition<TConfig, TArtifact>,
  "requiredAccessRules" | "produces" | "alsoProduces" | "consumes"
> {
  qualifiedId: string;
  /** Qualified id (`<plugin>.<local>`) of the artifact type produced. */
  produces?: string;
  /** Qualified ids of the further artifact types produced. */
  alsoProduces?: string[];
  /** Local ids of the artifact types consumed (qualified by `ownerPluginId`). */
  consumes?: string[];
  /** The qualified ids (`<plugin>.<resource>.<level>`) of the declared rules. */
  requiredAccessRules?: string[];
  ownerPluginId: string;
  /** JSON Schema view of the config schema. */
  configJsonSchema: Record<string, unknown>;
}
