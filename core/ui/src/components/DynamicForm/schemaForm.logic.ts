import type { FieldProblem } from "./schemaValidation.logic";

/** Whether two form values differ (key order and `undefined` leaves ignored). */
export function isDirty({
  value,
  initialValue,
}: {
  value: Record<string, unknown>;
  initialValue: Record<string, unknown>;
}): boolean {
  return stable(value) !== stable(initialValue);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(entry).toSorted()) {
        const child = (entry as Record<string, unknown>)[key];
        if (child !== undefined) sorted[key] = child;
      }
      return sorted;
    }
    return entry;
  });
}

/** One line of the error summary shown above the form after a failed submit. */
export interface ErrorSummaryItem {
  path: string;
  /** The top-level field the link focuses. */
  fieldKey: string;
  message: string;
}

/** The error summary lines, one per problem, in form order. */
export function errorSummary({
  problems,
  fieldOrder,
}: {
  problems: readonly FieldProblem[];
  fieldOrder: readonly string[];
}): ErrorSummaryItem[] {
  const position = new Map(fieldOrder.map((key, index) => [key, index]));
  return problems
    .map((problem) => ({
      path: problem.path,
      fieldKey: problem.path.split(".")[0],
      message: problem.message,
    }))
    .toSorted(
      (a, b) =>
        (position.get(a.fieldKey) ?? Number.MAX_SAFE_INTEGER) -
        (position.get(b.fieldKey) ?? Number.MAX_SAFE_INTEGER),
    );
}

/** Merge server problems (by path) after client problems; the client wins per path. */
export function mergeProblems({
  client,
  server,
}: {
  client: readonly FieldProblem[];
  server: Readonly<Record<string, string>> | undefined;
}): FieldProblem[] {
  const out = [...client];
  const seen = new Set(client.map((problem) => problem.path));
  for (const [path, message] of Object.entries(server ?? {})) {
    if (seen.has(path)) continue;
    out.push({ path, message, kind: "other" });
  }
  return out;
}
