import type { CompletionField, CompletionFilter, ShellEnvVar } from "@checkstack/ui";
import type { VariableEntry, VariableScope } from "@checkstack/automation-common";
import { toShellEnvKey } from "@checkstack/automation-common";

/**
 * Built-in template filters shipped by the engine. Mirrors the registry
 * built in `@checkstack/template-engine` → `createDefaultFilterRegistry`.
 * Drives the "filter" stage of staged completion (after a `|`).
 *
 * Hand-written rather than auto-derived so we can supply human-readable
 * signatures + short descriptions (the engine stores only the function).
 */
export const TEMPLATE_FILTERS: readonly CompletionFilter[] = [
  { name: "default", signature: "fallback", description: "Substitute when null / undefined / empty.", hasArgs: true },
  { name: "upper", description: "Uppercase a string." },
  { name: "lower", description: "Lowercase a string." },
  { name: "capitalize", description: "Capitalize the first letter." },
  { name: "trim", description: "Strip leading + trailing whitespace." },
  { name: "truncate", signature: "length", description: "Truncate to N chars, append …", hasArgs: true },
  { name: "length", description: "How long a text or a list is." },
  { name: "json", description: "Stringify a value as JSON." },
  { name: "urlencode", description: "Encode a value for a URL or a form-data body." },
  { name: "iso", description: "Format a date as ISO-8601." },
  { name: "date", signature: "format", description: 'Format: "ISO" | "date" | "time" | "unix" | "rfc2822".', hasArgs: true },
  { name: "join", signature: "separator", description: 'Join an array (default ", ").', hasArgs: true },
  { name: "replace", signature: "search, replacement", description: "Replace every occurrence.", hasArgs: true },
  { name: "not", description: "Negate truthiness." },
  { name: "minutes", description: "A number of minutes, as milliseconds (e.g. 30 | minutes)." },
  { name: "hours", description: "A number of hours, as milliseconds (e.g. 2 | hours)." },
  { name: "duration_since", description: "Milliseconds elapsed since an ISO timestamp." },
  { name: "older_than", signature: "thresholdMs", description: "True when an ISO timestamp is at least N ms in the past (e.g. ts | older_than(30 | minutes)).", hasArgs: true },
  { name: "contains", signature: "needle", description: "True when a string contains the substring, or an array contains the value.", hasArgs: true },
];

/**
 * Map the in-scope completion fields to the `$CHECKSTACK_*` env vars a
 * shell script action receives. Uses the shared {@link toShellEnvKey}
 * rule so the `$` names suggested here are exactly the ones the backend
 * injects at run time.
 */
export function fieldsToShellEnvVars(
  fields: readonly CompletionField[],
): ShellEnvVar[] {
  // Derive from the canonical dotted `path`, NOT `templateRef`. The
  // backend's `toShellEnvKey` injection is path-based, so deriving from
  // `path` keeps the `$CHECKSTACK_*` names suggested here byte-identical
  // to what the runtime injects (bracket-notation templateRefs would
  // produce different — and wrong — env var names).
  return fields.map((field) => ({
    name: toShellEnvKey(field.path),
    description: field.type ? `${field.path} (${field.type})` : field.path,
  }));
}

/**
 * Flatten a resolved `VariableScope` to the fields the completion
 * provider offers in its "field" stage. Object-typed parents are
 * skipped — operators interpolate leaf values, not whole objects — but
 * `referenceable` nodes (arrays) are emitted alongside their element
 * children so both `{{ ...tags }}` and `{{ ...tags[0] }}` are offered.
 * Each field carries its `enumValues` (when the schema declared an
 * `enum`) so the provider's "value" stage can suggest concrete
 * comparisons.
 */
export function flattenScopeToFields(scope: VariableScope): CompletionField[] {
  const out: CompletionField[] = [];
  const visit = (entries: readonly VariableEntry[]): void => {
    for (const entry of entries) {
      // Emit a field for every leaf, plus any node explicitly flagged
      // `referenceable` (arrays — both the whole array and its elements are
      // insertable). Always recurse into children regardless.
      if (!entry.children?.length || entry.referenceable) {
        out.push({
          path: entry.path,
          templateRef: entry.templateRef ?? entry.path,
          type: entry.type,
          description: entry.description,
          enumValues: extractEnum(entry.jsonSchema),
        });
      }
      if (entry.children?.length) visit(entry.children);
    }
  };
  visit(scope.entries);
  return out;
}

function extractEnum(
  jsonSchema: Record<string, unknown> | undefined,
): Array<string | number | boolean> | undefined {
  const candidate = jsonSchema?.enum;
  if (!Array.isArray(candidate)) return undefined;
  const usable = candidate.filter(
    (v): v is string | number | boolean =>
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean",
  );
  return usable.length > 0 ? usable : undefined;
}
