import type { ProcedureMetadata } from "./types";

/**
 * `{{tool:<name>}}`. The name is restricted to tool-name characters (letters,
 * digits, `.`, `_`, `-`) and bounded in length, so it can never contain `{`,
 * `}` or `:`. That keeps matching linear: overlapping candidates such as
 * `{{tool:{{tool:...` cannot backtrack into each other (no ReDoS on
 * plugin-contributed or otherwise untrusted prose).
 */
const TOOL_PLACEHOLDER_SOURCE = String.raw`\{\{tool:([A-Za-z0-9_.-]{1,200})\}\}`;

/** A fresh global placeholder regex (never share a stateful `/g` instance). */
function toolPlaceholderPattern(): RegExp {
  return new RegExp(TOOL_PLACEHOLDER_SOURCE, "g");
}

/**
 * Replace every `{{tool:<name>}}` placeholder in `text` with `replace(name)`.
 * The single placeholder primitive: every other placeholder helper (and every
 * consumer that strips or rewrites placeholders) goes through it, so there is
 * exactly one pattern to keep safe.
 */
export function replaceAiToolPlaceholders({
  text,
  replace,
}: {
  text: string;
  replace: (props: { name: string; match: string }) => string;
}): string {
  return text.replaceAll(toolPlaceholderPattern(), (match, name: string) =>
    replace({ name, match }),
  );
}

/**
 * Replace `{{tool:<name>}}` placeholders in model-facing prose. `resolve`
 * returns the provider-safe tool name, or `undefined` when the name is
 * unknown; unknown placeholders are left in place and reported in `unresolved`.
 */
export function resolveAiToolPlaceholders({
  text,
  resolve,
}: {
  text: string;
  resolve: (name: string) => string | undefined;
}): { text: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const resolved = replaceAiToolPlaceholders({
    text,
    replace: ({ name, match }) => {
      const target = resolve(name);
      if (target === undefined) {
        if (!unresolved.includes(name)) unresolved.push(name);
        return match;
      }
      return target;
    },
  });
  return { text: resolved, unresolved };
}

/** Tool names referenced by `{{tool:...}}` placeholders in `text`, de-duplicated, in order. */
export function extractAiToolPlaceholders({
  text,
}: {
  text: string;
}): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(toolPlaceholderPattern())) {
    names.add(match[1]);
  }
  return [...names];
}

/**
 * Whether a procedure with this `userType` must declare `ai` exposure.
 * `service` and `anonymous` procedures are never exposed.
 */
export function isAiExposureRequired({
  userType,
}: {
  userType: ProcedureMetadata["userType"];
}): boolean {
  return (
    userType === "public" || userType === "authenticated" || userType === "user"
  );
}
