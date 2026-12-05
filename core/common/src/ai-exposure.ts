import type { ProcedureMetadata } from "./types";

const TOOL_PLACEHOLDER = /\{\{tool:([^}\s]+)\}\}/g;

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
  const resolved = text.replaceAll(TOOL_PLACEHOLDER, (match, name: string) => {
    const target = resolve(name);
    if (target === undefined) {
      if (!unresolved.includes(name)) unresolved.push(name);
      return match;
    }
    return target;
  });
  return { text: resolved, unresolved };
}

/** Tool names referenced by `{{tool:...}}` placeholders in `text`, de-duplicated. */
export function extractAiToolPlaceholders({
  text,
}: {
  text: string;
}): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(TOOL_PLACEHOLDER)) names.add(match[1]);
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
