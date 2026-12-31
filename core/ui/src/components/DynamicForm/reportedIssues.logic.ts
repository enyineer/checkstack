/**
 * Problems a contributed field renderer reports to its form (`reportIssues`):
 * kept per top-level field, turned into the flat `field.path` error map the
 * form's validity and messages read. See `reportedIssues.logic.test.ts`.
 */
import type { FieldIssue } from "@checkstack/frontend-api";
import type { FieldErrorMap } from "./validation.logic";

export type ReportedIssues = Readonly<Record<string, readonly FieldIssue[]>>;

const sameIssues = (a: readonly FieldIssue[], b: readonly FieldIssue[]): boolean =>
  a.length === b.length &&
  a.every(
    (issue, index) =>
      issue.message === b[index]?.message &&
      issue.path.join("\u0000") === b[index]?.path.join("\u0000"),
  );

/** The reports with `key`'s replaced; the SAME object when nothing changed (no re-render). */
export function withReportedIssues({
  current,
  key,
  issues,
}: {
  current: ReportedIssues;
  key: string;
  issues: readonly FieldIssue[];
}): ReportedIssues {
  const before = current[key] ?? [];
  if (sameIssues(before, issues)) return current;
  const { [key]: _removed, ...rest } = current;
  return issues.length === 0 ? rest : { ...rest, [key]: issues };
}

/** The error map of the reports: `steps.1.url` (or `steps` for a whole-field problem) to its first message. */
export function reportedIssuesToErrors({
  reported,
}: {
  reported: ReportedIssues;
}): FieldErrorMap {
  const errors: FieldErrorMap = {};
  for (const [key, issues] of Object.entries(reported)) {
    for (const issue of issues) {
      const path = [key, ...issue.path].join(".");
      errors[path] ??= issue.message;
    }
  }
  return errors;
}
