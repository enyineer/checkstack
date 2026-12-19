/**
 * The removed `trigger.eventId` run-scope alias.
 *
 * The run scope used to expose the trigger's event id twice: `trigger.event`
 * (canonical) and `trigger.eventId` (a back-compat alias). The alias is gone
 * and drizzle migration 0019 rewrote every stored reference. Two paths can
 * still bring it back, and both are handled here:
 *
 * - A GitOps `Automation` file in a repository. The reconcile rewrites it
 *   through {@link triggerEventIdAliasUpgrade} (registered in
 *   `definition-upgrades.ts`) and records a sync warning telling the user to
 *   update the file, exactly like every other definition upgrade. A stale
 *   file therefore never breaks a sync and never stores the alias.
 * - An interactive / API / AI definition (`validateDefinition`, the
 *   `automation.propose` dry run, create / update). Those are rejected with
 *   {@link collectTriggerEventIdAliasIssues}: one issue per field, with its
 *   path and the fix, so the author writes the canonical key.
 *
 * The patterns match the SQL of migration 0019: only a whole
 * `trigger.eventId`, `trigger['eventId']` or `trigger["eventId"]` reference
 * (not `trigger.eventIdX`, not `mytrigger.eventId`).
 */
import type { DefinitionIssue } from "../validate-definition";

export const REMOVED_ALIAS = "trigger.eventId";
export const CANONICAL_KEY = "trigger.event";

const DOT_PATTERN = /(?<![\w$])trigger\.eventId(?![\w$])/g;
const BRACKET_PATTERN = /(?<![\w$])trigger\[(["'])eventId\1\]/g;

function rewriteString(text: string): { value: string; count: number } {
  let count = 0;
  const value = text
    .replaceAll(DOT_PATTERN, () => {
      count += 1;
      return CANONICAL_KEY;
    })
    .replaceAll(BRACKET_PATTERN, (_match, quote: string) => {
      count += 1;
      return `trigger[${quote}event${quote}]`;
    });
  return { value, count };
}

/** Every string in a JSON-like value with its path. */
function* walkStrings(
  value: unknown,
  path: Array<string | number>,
): Generator<{ text: string; path: Array<string | number> }> {
  if (typeof value === "string") {
    yield { text: value, path };
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* walkStrings(item, [...path, index]);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) yield* walkStrings(item, [...path, key]);
  }
}

function rewriteValue(value: unknown): { value: unknown; count: number } {
  if (typeof value === "string") return rewriteString(value);
  if (Array.isArray(value)) {
    let count = 0;
    const items = value.map((item) => {
      const rewritten = rewriteValue(item);
      count += rewritten.count;
      return rewritten.value;
    });
    return { value: count > 0 ? items : value, count };
  }
  if (value !== null && typeof value === "object") {
    let count = 0;
    const entries = Object.entries(value).map(([key, item]) => {
      const rewritten = rewriteValue(item);
      count += rewritten.count;
      return [key, rewritten.value] as const;
    });
    return { value: count > 0 ? Object.fromEntries(entries) : value, count };
  }
  return { value, count: 0 };
}

/**
 * Rewrite every `trigger.eventId` reference in a definition to
 * `trigger.event`. Pure and idempotent; `rewritten === 0` means unchanged.
 */
export function rewriteTriggerEventIdAlias(
  definition: Record<string, unknown>,
): { definition: Record<string, unknown>; rewritten: number } {
  const { value, count } = rewriteValue(definition);
  return {
    definition: count > 0 ? (value as Record<string, unknown>) : definition,
    rewritten: count,
  };
}

/**
 * One issue per string field of the definition that still references the
 * removed alias, with its path and the fix.
 */
export function collectTriggerEventIdAliasIssues(definition: unknown): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  for (const { text, path } of walkStrings(definition, [])) {
    if (rewriteString(text).count === 0) continue;
    issues.push({
      path,
      message: `"${REMOVED_ALIAS}" was removed from the run scope. Use "${CANONICAL_KEY}" instead (same value: the id of the event that started the run).`,
    });
  }
  return issues;
}
