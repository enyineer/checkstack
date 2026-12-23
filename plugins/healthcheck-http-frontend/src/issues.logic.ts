/**
 * Validation problems of a flow, placed on the card and the tab they belong
 * to. Problems come from three places: the form (`issues` the host passes),
 * the stored schema (`flowStepsSchema`, including the checks across steps such
 * as unique ids and references to later steps) and the secret mapping. They
 * are merged, de-duplicated and grouped by step. See `issues.logic.test.ts`.
 */
import { issueText } from "@checkstack/common";
import type { FieldIssue } from "@checkstack/frontend-api";
import {
  MAX_FLOW_STEPS,
  findReferences,
  flowStepsSchema,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import type { SecretEnv } from "./secrets.logic";

/** The tabs of the step panel. */
export type StepTab = "request" | "extract" | "assertions";

const REQUEST_KEYS = new Set([
  "id",
  "name",
  "method",
  "url",
  "headers",
  "body",
  "delayBeforeMs",
  "timeout",
]);

/** The tab a problem inside a step belongs to (`path` is relative to the step). */
export function tabForIssue({
  path,
}: {
  path: ReadonlyArray<string | number>;
}): StepTab {
  const key = path[0];
  if (key === "extract") return "extract";
  if (key === "assertions") return "assertions";
  if (typeof key === "string" && REQUEST_KEYS.has(key)) return "request";
  return "request";
}

const FIELD_LABELS: Record<string, string> = {
  id: "Id",
  name: "Name",
  method: "Method",
  url: "URL",
  body: "Body",
  delayBeforeMs: "Delay before",
  timeout: "Timeout",
};

/** The fields inside a header, an extract or a rule, as their inputs are labelled. */
const ENTRY_LABELS: Record<string, string> = {
  name: "name",
  value: "value",
  variable: "variable",
  source: "source",
  path: "path",
  expression: "expression",
  field: "field",
  operator: "comparison",
};

/** A reader's name for the place a problem sits ("Header 2 value", "Extract 1 variable"). */
export function describeIssuePlace({
  path,
}: {
  path: ReadonlyArray<string | number>;
}): string {
  const [key, index, leaf] = path;
  if (typeof key === "string" && key in FIELD_LABELS) return FIELD_LABELS[key] as string;
  const group = key === "headers" ? "Header" : key === "extract" ? "Extract" : key === "assertions" ? "Rule" : "Step";
  if (typeof index === "number") {
    return `${group} ${index + 1}${typeof leaf === "string" && ENTRY_LABELS[leaf] ? ` ${ENTRY_LABELS[leaf]}` : ""}`;
  }
  return group;
}

/** A problem with a path of its own, or the whole list when the path is empty. */
function sameIssue(a: FieldIssue, b: FieldIssue): boolean {
  return a.message === b.message && a.path.join("\u0000") === b.path.join("\u0000");
}

/** Merge lists of problems, dropping repeats (the same message on the same path). */
export function mergeIssues({
  lists,
}: {
  lists: ReadonlyArray<readonly FieldIssue[]>;
}): FieldIssue[] {
  const merged: FieldIssue[] = [];
  for (const issue of lists.flat()) {
    if (!merged.some((existing) => sameIssue(existing, issue))) merged.push(issue);
  }
  return merged;
}

/** Text fields of a step a reference may sit in, with the path of each. */
function referenceFields({
  step,
  index,
}: {
  step: RequestStep;
  index: number;
}): Array<{ text: string; path: Array<string | number> }> {
  return [
    { text: step.url, path: [index, "url"] },
    ...(step.headers ?? []).map((header, headerIndex) => ({
      text: header.value,
      path: [index, "headers", headerIndex, "value"],
    })),
    ...(step.body === undefined ? [] : [{ text: step.body, path: [index, "body"] }]),
  ];
}

/** `{{ steps.x.y }}` without the `$`: an environment template, not a runtime reference. */
const MISSING_SIGIL = /(?<!\$)\{\{\s*(?:steps|env)\./;

/** The words for a too short or too long step list (zod's own read like a schema). */
function listIssueMessage({
  code,
  path,
}: {
  code: string;
  path: ReadonlyArray<string | number>;
}): string | undefined {
  if (path.length > 0) return undefined;
  if (code === "too_small") return "Add at least one step.";
  if (code === "too_big") return `A flow can have at most ${MAX_FLOW_STEPS} steps.`;
  return undefined;
}

/**
 * Problems the user can see before saving: the stored schema's, plus a secret
 * reference nothing maps and a reference written without its `$`.
 */
export function clientIssues({
  steps,
  secretEnv,
}: {
  steps: readonly RequestStep[];
  secretEnv: SecretEnv | undefined;
}): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const parsed = flowStepsSchema.safeParse(steps);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.filter(
        (segment): segment is string | number => typeof segment !== "symbol",
      );
      issues.push({ path, message: listIssueMessage({ code: issue.code, path }) ?? issue.message });
    }
  }
  const known = new Set(Object.keys(secretEnv ?? {}));
  for (const [index, step] of steps.entries()) {
    for (const { text, path } of referenceFields({ step, index })) {
      if (MISSING_SIGIL.test(text)) {
        issues.push({
          path,
          message:
            "A variable is written {{ ... }}. Use ${{ steps.<id>.<name> }} or ${{ env.<NAME> }} (with the dollar sign).",
        });
      }
      for (const reference of findReferences({ text })) {
        if (reference.kind === "env" && !known.has(reference.name)) {
          issues.push({
            path,
            message: `\${{ env.${reference.name} }} is not a secret of this flow. Use "Insert secret" to pick one.`,
          });
        }
      }
    }
  }
  return issues;
}

/** Problems by the index of the step they sit in; the rest (empty path or no step) are the list's own. */
export function groupIssuesByStep({
  issues,
}: {
  issues: readonly FieldIssue[];
}): { byStep: Map<number, FieldIssue[]>; flow: FieldIssue[] } {
  const byStep = new Map<number, FieldIssue[]>();
  const flow: FieldIssue[] = [];
  for (const issue of issues) {
    const [first] = issue.path;
    if (typeof first !== "number") {
      flow.push(issue);
      continue;
    }
    byStep.set(first, [...(byStep.get(first) ?? []), issue]);
  }
  return { byStep, flow };
}

/** Problems of one step, by the tab they belong to (paths made relative to the step). */
export function issuesByTab({
  issues,
}: {
  issues: readonly FieldIssue[];
}): Record<StepTab, FieldIssue[]> {
  const result: Record<StepTab, FieldIssue[]> = {
    request: [],
    extract: [],
    assertions: [],
  };
  for (const issue of issues) {
    const relative = issue.path.slice(1);
    result[tabForIssue({ path: relative })].push({ ...issue, path: relative });
  }
  return result;
}

/** One line for a card: "URL: enter a full URL". */
export function issueLine({ issue }: { issue: FieldIssue }): string {
  return issueText({
    ...(issue.path.length === 0 ? {} : { place: describeIssuePlace({ path: issue.path }) }),
    message: issue.message,
  });
}
