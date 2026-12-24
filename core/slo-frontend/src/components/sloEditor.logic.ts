import { defineForm } from "@checkstack/common";
import {
  sloObjectiveEditForm,
  sloObjectiveForm,
  sloObjectiveFormSchema,
  sloObjectiveSummary,
  type SloObjective,
} from "@checkstack/slo-common";
import {
  validateWithZod,
  type EditorIssue,
  type EditorSectionDef,
  type JsonSchema,
} from "@checkstack/ui";

/**
 * Pure rules of the full-page SLO editor. Validation, labels and bounds come
 * from `sloObjectiveForm` (slo-common); these seed the draft, split the form
 * into the page's sections and turn validation problems into save blockers.
 */

/** Values a new objective starts from: a common target plus the form defaults. */
export const NEW_SLO_DEFAULTS: Record<string, unknown> = {
  target: 99.9,
  windowDays: 30,
  ...sloObjectiveFormSchema
    .omit({ systemId: true, healthCheckConfigurationId: true, target: true, windowDays: true })
    .parse({}),
};

/** The draft an editor starts from. */
export function sloEditorInitialValue({
  objective,
  initialSystemId,
}: {
  objective?: SloObjective;
  initialSystemId?: string;
}): Record<string, unknown> {
  if (!objective) {
    return {
      ...NEW_SLO_DEFAULTS,
      ...(initialSystemId ? { systemId: initialSystemId } : {}),
    };
  }
  return {
    target: objective.target,
    windowDays: objective.windowDays,
    dependencyExclusion: objective.dependencyExclusion,
    excludedDependencyIds: objective.excludedDependencyIds ?? [],
    excludeMaintenanceWindows: objective.excludeMaintenanceWindows,
    burnRateThresholds: objective.burnRateThresholds,
  };
}

/** Whether the draft differs from what it was seeded with (key order ignored). */
export function sloEditorIsDirty({
  value,
  initialValue,
}: {
  value: Record<string, unknown>;
  initialValue: Record<string, unknown>;
}): boolean {
  return stableJson(value) !== stableJson(initialValue);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return inner;
    return Object.fromEntries(
      Object.entries(inner as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .toSorted(([a], [b]) => a.localeCompare(b)),
    );
  });
}

// --- Sections ---------------------------------------------------------------

export type SloEditorSectionId = "scope" | "objective" | "budget" | "ownership";

/**
 * The page's sections, in the order a person decides: what to measure, the
 * promise, how downtime counts, and (create only) who owns it.
 */
export function sloEditorSections({
  mode,
}: {
  mode: "create" | "edit";
}): EditorSectionDef<SloEditorSectionId>[] {
  return [
    { id: "scope", title: "What to measure" },
    { id: "objective", title: "Target" },
    { id: "budget", title: "Allowed downtime" },
    ...(mode === "create" ? [{ id: "ownership" as const, title: "Ownership" }] : []),
  ];
}

/** DOM id prefix of every SLO editor field (`slo-<key>`). */
export const SLO_FIELD_PREFIX = "slo";

/** DOM id of a top-level field (the jump target of its blocker). */
export function sloFieldAnchor({ key }: { key: string }): string {
  return `${SLO_FIELD_PREFIX}-${key}`;
}

/*
 * One form per page section, picked from the ONE declaration in slo-common, so
 * each section card renders only its own fields. The single declared section
 * has no title: the card around it is the heading.
 */
export const sloScopeForm = defineForm(
  sloObjectiveFormSchema.pick({ systemId: true, healthCheckConfigurationId: true }),
  { sections: [{ id: "scope", title: "" }] },
);
export const sloTargetForm = defineForm(
  sloObjectiveFormSchema.pick({ target: true, windowDays: true }),
  { sections: [{ id: "objective", title: "" }] },
);
export const sloBudgetForm = defineForm(
  sloObjectiveFormSchema.pick({
    dependencyExclusion: true,
    excludedDependencyIds: true,
    excludeMaintenanceWindows: true,
    burnRateThresholds: true,
  }),
  { sections: [{ id: "budget", title: "" }] },
);

/** One validation problem, kept with its field path for the inline message. */
export interface SloEditorProblem extends EditorIssue<SloEditorSectionId> {
  path: string;
}

const createJsonSchema = sloObjectiveForm.toJsonSchema() as JsonSchema;
const editJsonSchema = sloObjectiveEditForm.toJsonSchema() as JsonSchema;

/**
 * What blocks Save, in page order, each anchored on its field. Uses the exact
 * schema the server validates with, worded like the form's inline errors.
 */
export function sloEditorIssues({
  mode,
  value,
}: {
  mode: "create" | "edit";
  value: Record<string, unknown>;
}): SloEditorProblem[] {
  const form = mode === "create" ? sloObjectiveForm : sloObjectiveEditForm;
  const jsonSchema = mode === "create" ? createJsonSchema : editJsonSchema;
  const order = sloEditorSections({ mode }).map((section) => section.id);
  const problems = validateWithZod({ schema: form.schema, jsonSchema, value });
  return problems
    .map((problem) => {
      const key = problem.path.split(".")[0] ?? problem.path;
      const declared = jsonSchema.properties?.[key]?.["x-section"];
      const section: SloEditorSectionId =
        declared === "scope" || declared === "budget" ? declared : "objective";
      return {
        section,
        anchor: sloFieldAnchor({ key }),
        message: problem.message,
        path: problem.path,
      };
    })
    .toSorted((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
}

/** The inline message per field path (shown once a save was attempted). */
export function sloFieldErrors({
  problems,
}: {
  problems: ReadonlyArray<SloEditorProblem>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const problem of problems) out[problem.path] ??= problem.message;
  return out;
}

// --- Summaries ----------------------------------------------------------------

/**
 * How much downtime a target allows over its window, in words: "about 43
 * minutes". Undefined while the target or window is not a usable number.
 */
export function allowedDowntimeText({
  target,
  windowDays,
}: {
  target: unknown;
  windowDays: unknown;
}): string | undefined {
  if (typeof target !== "number" || typeof windowDays !== "number") return undefined;
  if (!Number.isFinite(target) || !Number.isFinite(windowDays)) return undefined;
  if (target < 0 || target > 100 || windowDays < 1) return undefined;
  const minutes = ((100 - target) / 100) * windowDays * 24 * 60;
  if (minutes === 0) return "no downtime";
  if (minutes < 1) return "under a minute";
  if (minutes < 120) return `about ${Math.round(minutes)} minutes`;
  const hours = minutes / 60;
  if (hours < 48) return `about ${roundOne(hours)} hours`;
  return `about ${roundOne(hours / 24)} days`;
}

function roundOne(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** "99.9% of checks healthy over 30 days, about 43 minutes of downtime allowed." */
export function sloTargetSummary({ value }: { value: Record<string, unknown> }): string {
  const target = typeof value.target === "number" ? value.target : undefined;
  const windowDays = typeof value.windowDays === "number" ? value.windowDays : undefined;
  if (target === undefined || windowDays === undefined) return "No target set";
  const allowed = allowedDowntimeText({ target, windowDays });
  const head = sloObjectiveSummary({ target, windowDays });
  return allowed ? `${head}, ${allowed} of downtime allowed` : head;
}

/** "Checkout, overall availability" / "No system chosen". */
export function sloScopeSummary({
  systemName,
  hasHealthCheck,
}: {
  systemName: string | undefined;
  hasHealthCheck: boolean;
}): string {
  if (!systemName) return "No system chosen";
  return `${systemName}, ${hasHealthCheck ? "one health check" : "overall availability"}`;
}

/** "Counts all downtime, planned maintenance included". */
export function sloBudgetSummary({ value }: { value: Record<string, unknown> }): string {
  const outages =
    value.dependencyExclusion === "self-only" ? "Ignores outages of dependencies" : "Counts all downtime";
  const maintenance =
    value.excludeMaintenanceWindows === true
      ? "planned maintenance excluded"
      : "planned maintenance included";
  return `${outages}, ${maintenance}`;
}
