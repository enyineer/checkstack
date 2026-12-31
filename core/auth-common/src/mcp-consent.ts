import {
  isWriteToolsLevelScope,
  namedWriteToolsLevel,
  writeToolsLevelScopes,
  type McpWriteToolsPolicy,
} from "./mcp-oauth-settings";

/** A scope that names one rule to change something (`incident.incident.manage`). */
const isWriteRuleScope = (scope: string): boolean =>
  scope.endsWith(".operate") || scope.endsWith(".manage");

/**
 * The scopes of `scopes` that a connection at `level` holds: only the markers
 * of its level (those the client asked for), and rules that change things only
 * when the level allows changes. What the consent page says and what the token
 * can do agree because both the page and the server apply this.
 */
export function scopesAtWriteLevel({
  scopes,
  level,
}: {
  scopes: readonly string[];
  level: McpWriteToolsPolicy;
}): string[] {
  const markers = writeToolsLevelScopes(level);
  return scopes.filter((scope) =>
    isWriteToolsLevelScope(scope)
      ? markers.includes(scope)
      : level !== "none" || !isWriteRuleScope(scope),
  );
}

/**
 * Why a consent decision cannot be accepted, or `undefined` when it can. An
 * approval has to name what it grants (better-auth reads a missing list as
 * "everything the app asked for"), and one that names no write level is
 * read-only.
 */
export function consentScopeProblem({
  scope,
}: {
  /** The space-separated list of the approval. */
  scope: string | undefined;
}): string | undefined {
  const scopes = (scope ?? "").split(" ").filter(Boolean);
  if (scopes.length === 0) return "The approval does not say what it allows.";
  const level = namedWriteToolsLevel(scopes) ?? "none";
  return scopesAtWriteLevel({ scopes, level }).length === scopes.length
    ? undefined
    : "The approval allows changes but does not name one level for them.";
}
