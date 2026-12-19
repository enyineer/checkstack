/**
 * One-time migration: point references to a `maintenance.clear_system` step's
 * artifact at its new local name.
 *
 * `clear_system` used to declare the `maintenance.window` artifact type (local
 * name `window`) while returning `{ systemId, closedMaintenanceIds }`, a shape
 * that type rejects. Produced artifacts are now validated, so the action
 * produces its own `maintenance.cleared_windows` type, and a stored reference
 * to it changes:
 *
 *   {{ artifacts.clear.window.closedMaintenanceIds }}
 *      ↓
 *   {{ artifacts.clear.cleared_windows.closedMaintenanceIds }}
 *
 * Only references to the id of a `clear_system` step are rewritten; a
 * `maintenance.create` step's `artifacts.<id>.window` stays as it is. The
 * stored artifact rows were re-typed by drizzle migration 0017. Idempotent: a
 * rewritten definition has no `window` reference left for those ids. Applied
 * on boot and on GitOps import through `definition-upgrades.ts`.
 */
export const CLEAR_SYSTEM_ACTION = "maintenance.clear_system";
export const OLD_LOCAL_NAME = "window";
export const NEW_LOCAL_NAME = "cleared_windows";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Ids of every `clear_system` step anywhere in the action tree. */
function clearSystemStepIds(value: unknown, into: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) clearSystemStepIds(item, into);
    return into;
  }
  const record = asRecord(value);
  if (!record) return into;
  if (record.action === CLEAR_SYSTEM_ACTION && typeof record.id === "string") {
    into.add(record.id);
  }
  for (const child of Object.values(record)) clearSystemStepIds(child, into);
  return into;
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * The `artifacts.<id>.window` segment in its dot and bracket spellings
 * (`artifacts.clear.window`, `artifacts["clear"]["window"]`, mixed), followed
 * by a non-identifier character so `artifacts.clear.windows` is left alone.
 */
function referencePattern(id: string): RegExp {
  const idPart = String.raw`(?:\.\s*${escapeRegExp(id)}|\[\s*["']${escapeRegExp(id)}["']\s*\])`;
  return new RegExp(
    String.raw`(\bartifacts\s*${idPart}\s*)(?:\.\s*${OLD_LOCAL_NAME}(?![\w$])|\[\s*(["'])${OLD_LOCAL_NAME}\2\s*\])`,
    "g",
  );
}

function rewriteStrings(
  value: unknown,
  patterns: RegExp[],
): { value: unknown; count: number } {
  if (typeof value === "string") {
    let count = 0;
    let next = value;
    for (const pattern of patterns) {
      next = next.replace(pattern, (_match, head: string, quote?: string) => {
        count += 1;
        return quote
          ? `${head}[${quote}${NEW_LOCAL_NAME}${quote}]`
          : `${head}.${NEW_LOCAL_NAME}`;
      });
    }
    return { value: next, count };
  }
  if (Array.isArray(value)) {
    let count = 0;
    const items = value.map((item) => {
      const rewritten = rewriteStrings(item, patterns);
      count += rewritten.count;
      return rewritten.value;
    });
    return { value: count > 0 ? items : value, count };
  }
  const record = asRecord(value);
  if (!record) return { value, count: 0 };
  let count = 0;
  const entries = Object.entries(record).map(([key, child]) => {
    const rewritten = rewriteStrings(child, patterns);
    count += rewritten.count;
    return [key, rewritten.value] as const;
  });
  return { value: count > 0 ? Object.fromEntries(entries) : value, count };
}

/**
 * Rewrite every reference to a `clear_system` step's artifact in a stored
 * definition. Pure, so the mapping is unit-testable. `rewritten === 0` means
 * "leave the row untouched".
 */
export function rewriteClearedWindowsReferences(
  definition: Record<string, unknown>,
): { definition: Record<string, unknown>; rewritten: number } {
  const ids = clearSystemStepIds(definition.actions, new Set());
  if (ids.size === 0) return { definition, rewritten: 0 };
  const patterns = [...ids].map((id) => referencePattern(id));
  const { value, count } = rewriteStrings(definition, patterns);
  return {
    definition: count > 0 ? (value as Record<string, unknown>) : definition,
    rewritten: count,
  };
}
