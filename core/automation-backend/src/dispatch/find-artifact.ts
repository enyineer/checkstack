/**
 * `find_artifact` / `close_artifact` helpers: resolving what a step searches
 * (source automations, keys), who may read another automation's artifacts,
 * and binding a found artifact into the run scope.
 *
 * State and scale: every artifact read and close goes to the shared
 * `automation_artifacts` table; the row ids a run may close are kept in the
 * run scope (persisted with the scope snapshot), so a run resumed on another
 * pod closes the same rows. Nothing here keeps process memory.
 */
import { z } from "zod";
import {
  EMPTY_READ_SCOPE,
  extractErrorMessage,
  isRuleGranted,
  type ReadScope,
} from "@checkstack/common";
import {
  FIND_ARTIFACT_FROM_ANY,
  FIND_ARTIFACT_FROM_THIS,
  FIND_ARTIFACT_KEY_SUBJECT,
  automationAccess,
  automationResourceTypes,
  subjectFromScope,
} from "@checkstack/automation-common";
import type { FilterRegistry, TemplateContext } from "@checkstack/template-engine";

import type { ArtifactSource } from "../artifact-store";
import { renderExpression, renderString } from "./render";

// ─── Row refs kept in the run scope ───────────────────────────────────────

/**
 * Scope key holding the row id behind each bound `artifacts.<id>.<name>`, so
 * `close_artifact` can close exactly the artifact a template names. Not a
 * template namespace (the editor never offers it); persisted with the scope.
 */
export const ARTIFACT_REFS_SCOPE_KEY = "_artifactRefs";

const ArtifactRowRefSchema = z.object({
  artifactId: z.string(),
  automationId: z.string(),
});

export type ArtifactRowRef = z.infer<typeof ArtifactRowRefSchema>;

const ArtifactRefsSchema = z.record(
  z.string(),
  z.record(z.string(), ArtifactRowRefSchema),
);

function readRefs(scope: Record<string, unknown>): Record<string, Record<string, ArtifactRowRef>> {
  const parsed = ArtifactRefsSchema.safeParse(scope[ARTIFACT_REFS_SCOPE_KEY]);
  return parsed.success ? parsed.data : {};
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Bind an artifact into the run scope as `artifacts.<actionId>.<localName>`
 * (the shape a producing step writes) and remember the row behind it. `ref`
 * undefined records no row (nothing a close_artifact step could close).
 */
export function bindArtifact({
  scope,
  actionId,
  localName,
  data,
  ref,
}: {
  scope: Record<string, unknown>;
  actionId: string;
  localName: string;
  data: unknown;
  ref?: ArtifactRowRef;
}): void {
  const artifacts = asRecord(scope.artifacts);
  scope.artifacts = {
    ...artifacts,
    [actionId]: { ...asRecord(artifacts[actionId]), [localName]: data },
  };
  const refs = readRefs(scope);
  const forAction = { ...refs[actionId] };
  if (ref) forAction[localName] = ref;
  else delete forAction[localName];
  scope[ARTIFACT_REFS_SCOPE_KEY] = { ...refs, [actionId]: forAction };
}

/** Remove `artifacts.<actionId>.<localName>` (a find that matched nothing). */
export function unbindArtifact({
  scope,
  actionId,
  localName,
}: {
  scope: Record<string, unknown>;
  actionId: string;
  localName: string;
}): void {
  const artifacts = asRecord(scope.artifacts);
  const forAction = { ...asRecord(artifacts[actionId]) };
  delete forAction[localName];
  scope.artifacts = { ...artifacts, [actionId]: forAction };
  const refs = readRefs(scope);
  if (refs[actionId]) {
    const rest = { ...refs[actionId] };
    delete rest[localName];
    scope[ARTIFACT_REFS_SCOPE_KEY] = { ...refs, [actionId]: rest };
  }
}

/** The row behind `artifacts.<actionId>.<localName>`, if one is bound. */
export function artifactRowOf({
  scope,
  actionId,
  localName,
}: {
  scope: Record<string, unknown>;
  actionId: string;
  localName: string;
}): ArtifactRowRef | undefined {
  return readRefs(scope)[actionId]?.[localName];
}

// ─── Who may read another automation's artifacts ─────────────────────────

/**
 * The principal a cross-automation artifact read runs as. A run reads as its
 * `runAs` application; `service` is a trusted platform caller.
 */
export type ArtifactReadPrincipal =
  | { kind: "service" }
  | { kind: "application"; id: string; accessRules: ReadonlyArray<string> }
  | { kind: "none" };

/**
 * The automations whose artifacts `principal` may read: the same rule as the
 * UI (`automation.automation.read`, global or through team grants). Pure
 * apart from the injected `resolveReadScope` (the auth service). FAILS
 * CLOSED: no principal, or an auth error, reads nothing.
 */
export async function resolveArtifactReadScope({
  principal,
  resolveReadScope,
}: {
  principal: ArtifactReadPrincipal;
  resolveReadScope: (input: {
    userId: string;
    userType: "application";
    objectType: string;
    action: "read";
    hasGlobalAccess: boolean;
  }) => Promise<ReadScope>;
}): Promise<ReadScope> {
  if (principal.kind === "service") return { kind: "all", except: [] };
  if (principal.kind === "none") return EMPTY_READ_SCOPE;
  const hasGlobalAccess = isRuleGranted({
    granted: [...principal.accessRules],
    rule: automationAccess.read.qualifiedId,
  });
  try {
    return await resolveReadScope({
      userId: principal.id,
      userType: "application",
      objectType: automationResourceTypes.automation,
      action: "read",
      hasGlobalAccess,
    });
  } catch {
    return EMPTY_READ_SCOPE;
  }
}

/** Whether a read scope covers one automation id. */
export function readScopeCovers({ scope, id }: { scope: ReadScope; id: string }): boolean {
  return scope.kind === "all" ? !scope.except.includes(id) : scope.ids.includes(id);
}

// ─── What a find_artifact step searches ──────────────────────────────────

/** Which automations a `find_artifact` reads, or why it cannot. */
export type FindArtifactSourceResolution =
  | { source: ArtifactSource; description: string }
  | { problem: string };

/**
 * Resolve `find_artifact.from`. This automation's own artifacts need no
 * extra access; any other automation needs read access for the run-as
 * account (`readScope`, resolved lazily so a same-automation find never
 * calls the auth service).
 */
export async function resolveFindArtifactSource({
  from,
  ownAutomationId,
  readScope,
}: {
  from: string;
  ownAutomationId: string;
  readScope: () => Promise<ReadScope>;
}): Promise<FindArtifactSourceResolution> {
  if (from === FIND_ARTIFACT_FROM_THIS || from === ownAutomationId) {
    return {
      source: { kind: "automation", automationId: ownAutomationId },
      description: "this automation",
    };
  }
  const scope = await readScope();
  if (from === FIND_ARTIFACT_FROM_ANY) {
    return {
      source: { kind: "scope", scope },
      description: "every automation the run-as account can read",
    };
  }
  if (!readScopeCovers({ scope, id: from })) {
    return {
      problem: `The run-as account cannot read automation "${from}" (or it does not exist), so its artifacts cannot be searched. Give the account read access to that automation.`,
    };
  }
  return {
    source: { kind: "automation", automationId: from },
    description: `automation ${from}`,
  };
}

const WHOLE_EXPRESSION = /^\s*\{\{([\s\S]*)\}\}\s*$/;

/** The keys a `find_artifact` matches, or why it cannot search. */
export type FindArtifactKeyResolution =
  | { keys: string[] | undefined; description: string }
  | { problem: string };

/**
 * Resolve `find_artifact.key`: omitted = any key; `subject` = any of this
 * run's systems (none: nothing can match); otherwise a template rendering to
 * a key (a whole `{{ expr }}` may yield a list of keys).
 */
export function resolveFindArtifactKeys({
  key,
  scope,
  filters,
}: {
  key: string | undefined;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
}): FindArtifactKeyResolution {
  if (key === undefined) return { keys: undefined, description: "any key" };
  if (key.trim() === FIND_ARTIFACT_KEY_SUBJECT) {
    const { systems } = subjectFromScope(scope);
    return {
      keys: systems,
      description:
        systems.length === 0
          ? "this run's system (the run has none, so nothing can match)"
          : `this run's ${systems.length === 1 ? "system" : "systems"} ${systems.join(", ")}`,
    };
  }
  let value: unknown;
  try {
    const whole = WHOLE_EXPRESSION.exec(key);
    value = whole
      ? renderExpression(whole[1]!.trim(), scope as TemplateContext, filters)
      : renderString(key, scope as TemplateContext, filters);
  } catch (error) {
    return { problem: `Could not render find_artifact.key "${key}": ${extractErrorMessage(error)}` };
  }
  const values = (Array.isArray(value) ? value : [value]).filter(
    (item) => item !== null && item !== undefined && item !== "",
  );
  if (values.length === 0) {
    return {
      problem: `find_artifact.key "${key}" rendered to nothing, so the step would match artifacts of any key. Fix the template, or remove key to search every key on purpose.`,
    };
  }
  const keys: string[] = [];
  for (const item of values) {
    if (typeof item !== "string" && typeof item !== "number") {
      return { problem: `find_artifact.key "${key}" rendered to ${typeof item}, not a key.` };
    }
    keys.push(String(item));
  }
  return { keys, description: `key ${keys.join(", ")}` };
}

// ─── Artifact identity ────────────────────────────────────────────────────

/**
 * The key a produced artifact is stored under (what it is about): the
 * action's explicit key; else the run's system when the run is about exactly
 * one; else the run's context key; else none.
 */
export function resolveArtifactKey({
  explicit,
  scope,
  contextKey,
}: {
  explicit: string | undefined;
  scope: Record<string, unknown>;
  contextKey: string | null | undefined;
}): string | null {
  if (explicit !== undefined && explicit.trim().length > 0) return explicit;
  const { systems } = subjectFromScope(scope);
  if (systems.length === 1) return systems[0]!;
  return contextKey ?? null;
}
