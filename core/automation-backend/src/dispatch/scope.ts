/**
 * Variable scope construction for the dispatch engine.
 *
 * The shape exposed to templates is:
 *
 *   trigger.id, trigger.event, trigger.payload.*
 *   trigger.actor.{type,id,name}                 (who/what caused the event)
 *   variables.*                                  (from `variables` blocks)
 *   artifacts.<actionId>.<localArtifactName>.*  (set when an action produces;
 *                                                at run start pre-seeded with
 *                                                what each action produced for
 *                                                the same context key in an
 *                                                EARLIER run - see
 *                                                `seedContextArtifacts`)
 *   subject.systems, subject.system,             (the systems the run is
 *   subject.environment                           about: "This run's system")
 *   repeat.item, repeat.index                    (only inside a repeat)
 *   now (helper, ISO string of dispatch start)
 *
 * Keep this shape stable — the editor's intellisense reads it.
 */
import {
  SYSTEM_ACTOR,
  extractErrorMessage,
  type Actor,
} from "@checkstack/common";
import {
  EMPTY_RUN_SUBJECT,
  SUBJECT_SCOPE_ROOT,
  runSubjectScope,
  type RunSubject,
} from "@checkstack/automation-common";
import type { ArtifactTypeRegistry } from "../artifact-type-registry";
import type { DispatchContext, DispatchDeps } from "./types";
import { bindArtifact } from "./find-artifact";
import type { ActionRunScope } from "@checkstack/automation-backend-api";

/**
 * Build the initial scope at run start. Subsequent blocks (variables,
 * repeat) clone-and-extend this scope rather than mutating it, so a
 * variable defined inside a nested block does not leak to siblings.
 *
 * `actor` carries who/what caused the originating event (a user, an
 * application/API client, a service, or the system). It defaults to the
 * system actor so callers that don't have one still produce a complete scope.
 */
export function buildInitialScope(args: {
  triggerId: string;
  triggerEventId: string;
  payload: Record<string, unknown>;
  actor?: Actor;
  startedAt: Date;
  /**
   * The systems the run is about (see `resolveRunSubject`). Exposed as
   * `subject.systems`, `subject.system` (the first) and
   * `subject.environment`; absent = empty subject.
   */
  subject?: RunSubject;
}): Record<string, unknown> {
  return {
    [SUBJECT_SCOPE_ROOT]: runSubjectScope(args.subject ?? EMPTY_RUN_SUBJECT),
    trigger: {
      id: args.triggerId,
      event: args.triggerEventId,
      actor: args.actor ?? SYSTEM_ACTOR,
      payload: args.payload,
    },
    variables: {},
    artifacts: {},
    now: args.startedAt.toISOString(),
  };
}

/**
 * Local artifact name for a stored (qualified) artifact type: the registered
 * type's own id (e.g. `incident.incident` -> `incident`), falling back to the
 * segment after the last `.` for a type no longer registered.
 */
export function localArtifactName(
  deps: Pick<DispatchDeps, "registries">,
  qualifiedType: string,
): string {
  const registered = deps.registries.artifactTypes.getArtifactType(qualifiedType);
  if (registered) return registered.id;
  const dot = qualifiedType.lastIndexOf(".");
  return dot === -1 ? qualifiedType : qualifiedType.slice(dot + 1);
}

/**
 * Seed `scope.artifacts` with what each action of this automation produced
 * for the SAME context key in an earlier run (the newest open artifact per
 * action id), using the exact shape a producing action writes in-run:
 * `artifacts.<actionId>.<localName>`.
 *
 * This is what makes lifecycle automations easy: the run fired when a Jira
 * issue is closed can reference `artifacts.open_incident.incident.incidentId`
 * - the incident the run for that issue's creation opened - in any template
 * or condition, without searching for it. An action that runs again in this
 * run simply overwrites its seeded entry (in-run results always win).
 *
 * Only for runs with a context key: without one there is no entity to
 * correlate on, and "the last run's artifacts" would leak between unrelated
 * firings. Fail-open: a lookup error leaves `artifacts` empty, exactly the
 * pre-seeding behavior.
 */
export async function seedContextArtifacts({
  scope,
  deps,
  automationId,
  contextKey,
}: {
  scope: Record<string, unknown>;
  deps: Pick<DispatchDeps, "artifactStore" | "registries" | "logger">;
  automationId: string;
  contextKey: string | null;
}): Promise<void> {
  if (!contextKey) return;
  try {
    const latest = await deps.artifactStore.findLatestPerAction({
      automationId,
      contextKey,
    });
    await bindStoredArtifacts({ scope, deps, artifacts: latest });
  } catch (error) {
    deps.logger.warn(
      `Failed to load earlier-run artifacts for context ${contextKey}; continuing without them: ${extractErrorMessage(error)}`,
    );
  }
}

/** A stored artifact row, as far as binding it into a scope needs. */
export interface StoredArtifact {
  actionId: string | null;
  artifactType: string;
  schemaVersion: number;
  data: Record<string, unknown>;
  /** The row itself, for a `close_artifact` step; absent when only read. */
  id?: string;
  automationId?: string;
}

/**
 * Bind stored artifacts exactly like an in-run producer does
 * (`artifacts.<actionId>.<localName>`), the oldest first so the newest wins.
 * A row without an action id has no place in a run scope. Runs and replays of
 * them both use this, so they show one shape.
 */
export async function bindStoredArtifacts({
  scope,
  deps,
  artifacts,
}: {
  scope: Record<string, unknown>;
  deps: Pick<DispatchDeps, "registries">;
  artifacts: ReadonlyArray<StoredArtifact>;
}): Promise<void> {
  for (const artifact of artifacts) {
    const { id, automationId, actionId } = artifact;
    if (!actionId) continue;
    bindArtifact({
      scope,
      actionId,
      localName: localArtifactName(deps, artifact.artifactType),
      data: await migrateStoredArtifactData({
        artifactTypes: deps.registries.artifactTypes,
        artifact,
      }),
      ...(id && automationId ? { ref: { artifactId: id, automationId } } : {}),
    });
  }
}

/**
 * Push `variables.*` updates. Variable defs run before any downstream
 * action, so we merge into the existing `variables` namespace.
 */
export function extendVariables(
  scope: Record<string, unknown>,
  newVars: Record<string, unknown>,
): Record<string, unknown> {
  const existing = (scope.variables as Record<string, unknown>) ?? {};
  return { ...scope, variables: { ...existing, ...newVars } };
}

/**
 * Push `repeat.*` info onto the scope for the iteration body.
 */
export function withRepeatContext(
  scope: Record<string, unknown>,
  repeat: { index: number; item?: unknown },
): Record<string, unknown> {
  return { ...scope, repeat };
}

/**
 * Resolve and attach upstream artifacts the calling action declared in
 * `consumes`, exposed to the action keyed by the local type id.
 *
 * Correlation:
 * - a run WITH a context key reads the newest not-closed artifact of each type
 *   for that context key, from this run or an earlier one (the lifecycle
 *   case: resolve the incident the run for the same entity opened);
 * - a run WITHOUT a context key reads only artifacts of THIS run. With no
 *   entity to correlate on, "the newest artifact of that type from any run"
 *   would hand the run an unrelated firing's incident.
 *
 * Conflict policy: if several actions produced the same type, the most recent
 * wins. Operators who want explicit producer pinning reference by action id in
 * a template (`artifacts.<id>.<name>`), which the engine populates for every
 * producing action.
 */
export async function resolveConsumedArtifacts(
  ctx: DispatchContext,
  consumes: ReadonlyArray<string>,
  ownerPluginId: string,
): Promise<Record<string, unknown>> {
  if (consumes.length === 0) return {};
  const result: Record<string, unknown> = {};

  // `consumes` carries local artifact ids; the stored artifact type is the
  // fully-qualified `${pluginId}.${id}` the producing action wrote. Qualify
  // each against the consuming action's own plugin (same-plugin handoff), then
  // resolve every type in ONE `inArray` query instead of one lookup per type.
  const byQualifiedType = await ctx.deps.artifactStore.findLatestByTypes({
    automationId: ctx.run.automation.id,
    artifactTypes: consumes.map((localType) => `${ownerPluginId}.${localType}`),
    ...(ctx.run.contextKey
      ? { contextKey: ctx.run.contextKey }
      : { runId: ctx.run.runId }),
  });

  for (const localType of consumes) {
    // Key the result by the local id so the action's `execute` reads
    // `consumedArtifacts[localId]`.
    const found = byQualifiedType.get(`${ownerPluginId}.${localType}`);
    if (found) {
      result[localType] = await migrateStoredArtifactData({
        artifactTypes: ctx.deps.registries.artifactTypes,
        artifact: found,
      });
    }
  }

  return result;
}

/**
 * A stored artifact's data at its type's CURRENT schema version. A row written
 * at an older version runs the type's migration chain; a row of the current
 * version (or of a type that is no longer registered) is returned as stored.
 * A migration that throws leaves the stored data in place so one bad row
 * never fails the step that merely reads it.
 */
export async function migrateStoredArtifactData({
  artifactTypes,
  artifact,
}: {
  artifactTypes: Pick<ArtifactTypeRegistry, "getArtifactType">;
  artifact: { artifactType: string; schemaVersion: number; data: Record<string, unknown> };
}): Promise<Record<string, unknown>> {
  const type = artifactTypes.getArtifactType(artifact.artifactType);
  if (!type || artifact.schemaVersion >= type.schema.version) {
    return artifact.data;
  }
  try {
    const migrated = await type.schema.migrateRecord({
      version: artifact.schemaVersion,
      data: artifact.data,
    });
    return migrated.data as Record<string, unknown>;
  } catch {
    return artifact.data;
  }
}

/**
 * Project the dispatch scope into the {@link ActionRunScope} handed to an
 * action's `execute`. The internal `variables` key is normalized to the
 * public contract name `vars`, and the trigger identity (`id`, `event`,
 * `actor`) is projected so scripts can branch on which trigger fired and who
 * caused it.
 */
export function actionRunScope(
  runScope: Record<string, unknown>,
): ActionRunScope {
  const scope = runScope as {
    trigger?: {
      id?: unknown;
      event?: unknown;
      actor?: unknown;
      payload?: unknown;
    };
    artifacts?: unknown;
    variables?: unknown;
    repeat?: { index?: unknown; item?: unknown };
  };
  const trigger = scope.trigger;
  const event = typeof trigger?.event === "string" ? trigger.event : "";
  const result: ActionRunScope = {
    trigger: {
      id: typeof trigger?.id === "string" ? trigger.id : "",
      event,
      actor: isActor(trigger?.actor) ? trigger.actor : SYSTEM_ACTOR,
      payload: coerceRecord(trigger?.payload),
    },
    artifacts: coerceRecord(scope.artifacts),
    vars: coerceRecord(scope.variables),
  };
  if (scope.repeat && typeof scope.repeat.index === "number") {
    result.repeat = { index: scope.repeat.index, item: scope.repeat.item };
  }
  return result;
}

/** Narrow an unknown scope value to a string-keyed record (else `{}`). */
function coerceRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Structural check that a scope value is a usable {@link Actor}. */
function isActor(value: unknown): value is Actor {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.type === "string" && typeof candidate.id === "string"
  );
}
