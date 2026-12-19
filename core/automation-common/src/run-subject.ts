import { z } from "zod";
import { ENTITY_REF_META_KEY, RUN_SUBJECT_KINDS } from "./entity-ref";

/**
 * The run's subject: the systems a run is about.
 *
 * Resolved once when the run starts and stored with the run (durable, so
 * every pod and the run detail page read the same value), from, in order:
 *
 *   1. the outcome trigger's anchor (the system that became unhealthy, and
 *      its environment for per-environment outcomes);
 *   2. the trigger's own context entity, when that is a system (the
 *      trigger's `subject` extractor, e.g. "System created");
 *   3. otherwise empty.
 *
 * A step can widen it later from an artifact's entity refs (see
 * `setRunSubjectFromArtifact` in automation-backend). It is exposed in the
 * run scope as `subject.systems`, `subject.system` (the first) and
 * `subject.environment`, and is what a `{ subject: true }` target ("This
 * run's system") resolves to.
 */

/** Most systems one run's subject carries. */
export const RUN_SUBJECT_SYSTEMS_MAX = 200;

const SUBJECT_ID_MAX_LENGTH = 200;

export const RunSubjectSchema = z.object({
  systems: z
    .array(z.string().min(1).max(SUBJECT_ID_MAX_LENGTH))
    .max(RUN_SUBJECT_SYSTEMS_MAX)
    .describe("Ids of the systems this run is about. Empty when the trigger is not about a system."),
  environment: z
    .string()
    .min(1)
    .max(SUBJECT_ID_MAX_LENGTH)
    .optional()
    .describe("The environment the triggering instance belongs to, for per-environment outcomes."),
});

export type RunSubject = z.infer<typeof RunSubjectSchema>;

/** A run that is not about any system. */
export const EMPTY_RUN_SUBJECT: RunSubject = { systems: [] };

/** Scope root of the run's subject: `subject.systems`, `subject.system`. */
export const SUBJECT_SCOPE_ROOT = "subject";

/** What the run scope exposes under {@link SUBJECT_SCOPE_ROOT}. */
export interface RunSubjectScope {
  systems: string[];
  /** The first subject system, or null when the subject is empty. */
  system: string | null;
  environment: string | null;
}

/**
 * Normalise anything subject-shaped (a stored row, a trigger's extractor
 * result, a scope value) into a {@link RunSubject}: string ids only,
 * de-duplicated in order, capped. Never throws.
 */
export function normaliseRunSubject(input: unknown): RunSubject {
  if (typeof input !== "object" || input === null) return { systems: [] };
  const record = input as Record<string, unknown>;
  const rawSystems = Array.isArray(record["systems"]) ? record["systems"] : [];
  const systems: string[] = [];
  const seen = new Set<string>();
  for (const value of rawSystems) {
    if (typeof value !== "string" || value.length === 0) continue;
    if (value.length > SUBJECT_ID_MAX_LENGTH || seen.has(value)) continue;
    seen.add(value);
    systems.push(value);
    if (systems.length >= RUN_SUBJECT_SYSTEMS_MAX) break;
  }
  const environment = record["environment"];
  return typeof environment === "string" &&
    environment.length > 0 &&
    environment.length <= SUBJECT_ID_MAX_LENGTH
    ? { systems, environment }
    : { systems };
}

/** The scope value of a subject (`subject.systems`, `subject.system`, `subject.environment`). */
export function runSubjectScope(subject: RunSubject): RunSubjectScope {
  return {
    systems: [...subject.systems],
    system: subject.systems[0] ?? null,
    environment: subject.environment ?? null,
  };
}

/** The subject a run scope carries; empty when the scope has none (older runs). */
export function subjectFromScope(scope: unknown): RunSubject {
  if (typeof scope !== "object" || scope === null) return { systems: [] };
  return normaliseRunSubject((scope as Record<string, unknown>)[SUBJECT_SCOPE_ROOT]);
}

/** Union of two subjects (the first keeps its order and environment). */
export function mergeRunSubjects(base: RunSubject, extra: RunSubject): RunSubject {
  return normaliseRunSubject({
    systems: [...base.systems, ...extra.systems],
    environment: base.environment ?? extra.environment,
  });
}

// ─── Which triggers provide a subject ─────────────────────────────────────

/**
 * Whether runs of a trigger are about systems: `one` system, possibly
 * `many`, or `none` (e.g. a Jira trigger, a schedule). Derived from the
 * trigger's payload schema: every field marked `entityRef("catalog.system")`
 * feeds the subject. Outcome triggers always provide one (their anchor).
 */
export const TriggerSubjectProvisionSchema = z
  .enum(["one", "many", "none"])
  .describe(
    "Whether a run of this trigger is about systems (\"This run's system\"): one system, possibly many, or none. With none, a condition on this run's system needs a set_subject step first.",
  );

export type TriggerSubjectProvision = z.infer<typeof TriggerSubjectProvisionSchema>;

/**
 * Derive a trigger's subject provision from its payload JSON Schema: no
 * `catalog.system` ref => `none`; exactly one single-valued ref field =>
 * `one`; an array ref or several ref fields => `many`.
 */
export function subjectProvisionOfJsonSchema(
  jsonSchema: unknown,
): TriggerSubjectProvision {
  let singles = 0;
  let arrays = 0;
  const walk = (node: unknown, inArray: boolean, depth: number): void => {
    if (depth > 32 || typeof node !== "object" || node === null) return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child, inArray, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    if (record[ENTITY_REF_META_KEY] === RUN_SUBJECT_KINDS.system) {
      if (inArray) arrays += 1;
      else singles += 1;
      return;
    }
    for (const [key, child] of Object.entries(record)) {
      walk(child, inArray || key === "items", depth + 1);
    }
  };
  walk(jsonSchema, false, 0);
  if (arrays > 0 || singles > 1) return "many";
  return singles === 1 ? "one" : "none";
}

/** True when at least one of the triggers provides a subject. */
export function anyTriggerProvidesSubject(
  provisions: ReadonlyArray<TriggerSubjectProvision | undefined>,
): boolean {
  return provisions.some((p) => p === "one" || p === "many");
}
