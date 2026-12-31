/**
 * The run's subject ("This run's system"): resolving it at run start,
 * changing it mid-run (`set_subject`, or an artifact a later workstream
 * reads), and reading it back.
 *
 * State and scale: the subject is stored on the run row (`automation_runs.
 * subject`, durable) and mirrored into the run scope (`subject.*`, persisted
 * with the scope snapshot), so every pod that resumes or explains the run
 * reads the same value. Nothing here keeps process memory.
 */
import { extractErrorMessage } from "@checkstack/common";
import {
  EMPTY_RUN_SUBJECT,
  RUN_SUBJECT_KINDS,
  SUBJECT_SCOPE_ROOT,
  extractEntityRefsFromJsonSchema,
  mergeRunSubjects,
  normalizeRunSubject,
  runSubjectScope,
  subjectFromScope,
  type ActionInput,
  type AutomationDefinition,
  type RunSubject,
  type SetSubjectConfig,
} from "@checkstack/automation-common";
import type { FilterRegistry, TemplateContext } from "@checkstack/template-engine";

import type { RegisteredArtifactType, RegisteredTrigger } from "@checkstack/automation-backend-api";
import { renderExpression, renderString } from "./render";
import { enrichRunScopeWithOutcomes } from "./state-scope";
import type { DispatchContext, DispatchDeps } from "./types";

/**
 * The subject of a run started by `trigger` with `payload`: every
 * `entityRef("catalog.system")` field of the trigger's payload schema (an
 * outcome trigger's anchor, a system trigger's `systemId`), plus the first
 * `catalog.environment` ref as the environment. Empty for an unknown trigger
 * or one whose payload marks no system. Pure.
 */
export function resolveRunSubject({
  trigger,
  payload,
}: {
  trigger: Pick<RegisteredTrigger, "payloadJsonSchema"> | undefined;
  payload: Record<string, unknown>;
}): RunSubject {
  if (!trigger) return EMPTY_RUN_SUBJECT;
  const systems = extractEntityRefsFromJsonSchema({
    jsonSchema: trigger.payloadJsonSchema,
    data: payload,
    kind: RUN_SUBJECT_KINDS.system,
  });
  if (systems.length === 0) return EMPTY_RUN_SUBJECT;
  const [environment] = extractEntityRefsFromJsonSchema({
    jsonSchema: trigger.payloadJsonSchema,
    data: payload,
    kind: RUN_SUBJECT_KINDS.environment,
  });
  return normalizeRunSubject({ systems, environment });
}

/** The systems an artifact is about, read through its type's schema. */
export function subjectOfArtifact({
  artifactType,
  data,
}: {
  artifactType: Pick<RegisteredArtifactType, "jsonSchema">;
  data: unknown;
}): RunSubject {
  return normalizeRunSubject({
    systems: extractEntityRefsFromJsonSchema({
      jsonSchema: artifactType.jsonSchema,
      data,
      kind: RUN_SUBJECT_KINDS.system,
    }),
  });
}

/** Before and after of a subject change, as recorded in the run trace. */
export interface SubjectChange {
  before: RunSubject;
  after: RunSubject;
}

/**
 * Change the run's subject: update the scope (`subject.*`), store it on the
 * run row, and re-read every outcome condition so a later condition on
 * "this run's system" sees the new systems (snapshot keys include the
 * resolved subject). `mode: add` widens the current subject.
 */
export async function applyRunSubject({
  ctx,
  subject,
  mode = "replace",
}: {
  ctx: DispatchContext;
  subject: RunSubject;
  mode?: "replace" | "add";
}): Promise<SubjectChange> {
  const before = subjectFromScope(ctx.scope);
  const after =
    mode === "add" ? mergeRunSubjects(before, subject) : normalizeRunSubject(subject);
  ctx.scope[SUBJECT_SCOPE_ROOT] = runSubjectScope(after);
  await ctx.deps.runStore.updateRunSubject(ctx.run.runId, after);
  await enrichRunScopeWithOutcomes({
    scope: ctx.scope,
    deps: ctx.deps,
    automation: ctx.run.automation,
  });
  return { before, after };
}

/**
 * Engine helper for the artifact lifecycle / `find_artifact` work: make the
 * run about the systems an artifact refers to (its `catalog.system` entity
 * refs). An unknown artifact type leaves the subject unchanged and reports
 * why.
 */
export async function setRunSubjectFromArtifact({
  ctx,
  artifactType,
  data,
  mode = "replace",
}: {
  ctx: DispatchContext;
  /** Qualified artifact type id, e.g. `incident.incident`. */
  artifactType: string;
  data: unknown;
  mode?: "replace" | "add";
}): Promise<SubjectChange | { problem: string }> {
  const registered = ctx.deps.registries.artifactTypes.getArtifactType(artifactType);
  if (!registered) {
    return { problem: `Artifact type "${artifactType}" is not registered on this instance.` };
  }
  return applyRunSubject({
    ctx,
    subject: subjectOfArtifact({ artifactType: registered, data }),
    mode,
  });
}

// ─── set_subject ──────────────────────────────────────────────────────────

const ARTIFACT_REF = /^\s*\{\{\s*artifacts\.([A-Za-z_]\w*)(?:\.([A-Za-z_][\w-]*))?\s*\}\}\s*$/;
const WHOLE_EXPRESSION = /^\s*\{\{([\s\S]*)\}\}\s*$/;

/** The action with `id` anywhere in the action tree. */
export function findActionById(
  actions: ReadonlyArray<ActionInput>,
  id: string,
): ActionInput | undefined {
  for (const action of actions) {
    if (action.id === id) return action;
    const children: ActionInput[][] = [];
    if ("choose" in action) {
      for (const branch of action.choose) children.push(branch.sequence);
      if (action.else) children.push(action.else);
    }
    if ("parallel" in action) children.push(action.parallel);
    if ("sequence" in action) children.push(action.sequence);
    if ("repeat" in action) children.push(action.repeat.sequence);
    for (const list of children) {
      const found = findActionById(list, id);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * The qualified artifact type an action id produces in this automation
 * (`artifacts.<id>.*`), through the action registry.
 */
export function artifactTypeOfActionId({
  definition,
  actionId,
  getProduces,
}: {
  definition: Pick<AutomationDefinition, "actions">;
  actionId: string;
  getProduces: (qualifiedActionId: string) => string | undefined;
}): string | undefined {
  const action = findActionById(definition.actions, actionId);
  if (!action) return undefined;
  // A find_artifact step binds an artifact of its searched type.
  if ("find_artifact" in action) return action.find_artifact.type;
  if (!("action" in action)) return undefined;
  return getProduces(action.action);
}

/** What a `set_subject` step resolves to, or why it cannot. */
export type SetSubjectResolution =
  | { subject: RunSubject; source: string }
  | { problem: string };

/**
 * Resolve a `set_subject` config against the run scope. Pure apart from
 * template rendering: `from` reads the named artifact's system refs through
 * its type's schema; `systems` renders each entry (a whole `{{ expr }}` may
 * yield a list of ids).
 */
export function resolveSetSubject({
  config,
  scope,
  filters,
  definition,
  getProduces,
  getArtifactType,
}: {
  config: SetSubjectConfig;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
  definition: Pick<AutomationDefinition, "actions">;
  getProduces: (qualifiedActionId: string) => string | undefined;
  getArtifactType: (qualifiedId: string) => RegisteredArtifactType | undefined;
}): SetSubjectResolution {
  const context = scope as TemplateContext;
  if (config.from !== undefined) {
    const match = ARTIFACT_REF.exec(config.from);
    if (!match) {
      return {
        problem: `set_subject.from must name an artifact, like {{ artifacts.<step id>.<name> }}; got "${config.from}". Use systems for a list of system ids.`,
      };
    }
    const actionId = match[1]!;
    const qualified = artifactTypeOfActionId({ definition, actionId, getProduces });
    const artifactType = qualified ? getArtifactType(qualified) : undefined;
    if (!artifactType) {
      return {
        problem: `No artifact type is known for step "${actionId}": set_subject.from must name the result of a step that produces or finds an artifact.`,
      };
    }
    const artifacts = scope["artifacts"];
    const byAction =
      typeof artifacts === "object" && artifacts !== null
        ? (artifacts as Record<string, unknown>)[actionId]
        : undefined;
    const name = match[2] ?? artifactType.id;
    const data =
      typeof byAction === "object" && byAction !== null
        ? (byAction as Record<string, unknown>)[name]
        : undefined;
    if (data === undefined) {
      return {
        problem: `artifacts.${actionId}.${name} is not set in this run: the step has not produced it yet, or found nothing.`,
      };
    }
    return {
      subject: subjectOfArtifact({ artifactType, data }),
      source: `the systems of artifacts.${actionId}.${name}`,
    };
  }

  const systems: string[] = [];
  for (const entry of config.systems ?? []) {
    let value: unknown;
    try {
      const whole = WHOLE_EXPRESSION.exec(entry);
      value = whole
        ? renderExpression(whole[1]!.trim(), context, filters)
        : renderString(entry, context, filters);
    } catch (error) {
      return { problem: `Could not render set_subject.systems entry "${entry}": ${extractErrorMessage(error)}` };
    }
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (item === null || item === undefined || item === "") continue;
      if (typeof item !== "string") {
        return {
          problem: `set_subject.systems entry "${entry}" rendered to ${typeof item}, not a system id.`,
        };
      }
      systems.push(item);
    }
  }
  return { subject: normalizeRunSubject({ systems }), source: "the listed systems" };
}

/** Deps-bound lookups for {@link resolveSetSubject}. */
export function setSubjectLookups(deps: Pick<DispatchDeps, "registries">) {
  return {
    getProduces: (qualifiedActionId: string) =>
      deps.registries.actions.getAction(qualifiedActionId)?.produces,
    getArtifactType: (qualifiedId: string) =>
      deps.registries.artifactTypes.getArtifactType(qualifiedId),
  };
}
