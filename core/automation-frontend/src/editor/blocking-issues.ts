import { resolveActionOwner, type DefinitionIssue } from "./editor-validation";
import { describeIssue } from "./issue-text";

/**
 * Where a blocking issue can be "fixed" from. Drives the click affordance in
 * the save bar: a field of the page takes the focus, a problem of the
 * definition opens the card that has it.
 */
export type BlockingIssueTarget =
  | { kind: "field"; field: "name" | "runAs" }
  | { kind: "definition"; path: ReadonlyArray<string | number> };

export interface BlockingIssue {
  /** Human-readable, one-line description of what is incomplete. */
  message: string;
  /** Where the user should go to resolve it. */
  target: BlockingIssueTarget;
}

/**
 * Summarize everything currently blocking a save into a flat, ordered list of
 * actionable items. Mirrors the `canSave` predicate in `AutomationEditPage`
 * (name + run-as + definition validation), so the count shown next to the Save
 * button always matches whether Save is enabled.
 *
 * Pure and DOM-free so it can be unit-tested in isolation; the page wires the
 * resulting `target`s to focus/tab navigation.
 */
export function summarizeBlockingIssues({
  nameError,
  runAsError,
  definitionIssues,
}: {
  nameError?: string;
  runAsError?: string;
  definitionIssues: DefinitionIssue[];
}): BlockingIssue[] {
  const blockers: BlockingIssue[] = [];

  if (nameError) {
    blockers.push({ message: nameError, target: { kind: "field", field: "name" } });
  }
  if (runAsError) {
    blockers.push({
      message: runAsError,
      target: { kind: "field", field: "runAs" },
    });
  }

  for (const issue of definitionIssues) {
    blockers.push({
      message: formatDefinitionIssue(issue),
      target: { kind: "definition", path: issue.path },
    });
  }

  return blockers;
}

/**
 * "Trigger 1: Pick the systems this is about": the place, then the same words
 * the card itself shows.
 */
function formatDefinitionIssue(issue: DefinitionIssue): string {
  const where = describeLocation(issue.path);
  const what = describeIssue({ ...issue, tail: tailBelowCard(issue.path) });
  return where ? `${where}: ${what}` : what;
}

/** The part of the path below the card that shows the issue. */
function tailBelowCard(path: ReadonlyArray<string | number>): ReadonlyArray<string | number> {
  if (path[0] === "actions") return resolveActionOwner(path)?.tail ?? path;
  return typeof path[1] === "number" ? path.slice(2) : path;
}

/** "Trigger 1", "Step 2", "Condition 1" - where in the editor to look. */
function describeLocation(path: ReadonlyArray<string | number>): string | undefined {
  const [root, index] = path;
  if (typeof index !== "number") return undefined;
  if (root === "triggers") return `Trigger ${index + 1}`;
  if (root === "conditions") return `Condition ${index + 1}`;
  if (root === "actions") return `Step ${index + 1}`;
  return undefined;
}

/** A stable key for a blocker: the save bar's jump links name it. */
export function blockerAnchor({ target }: BlockingIssue): string {
  return target.kind === "field" ? target.field : `definition/${target.path.join("/")}`;
}
