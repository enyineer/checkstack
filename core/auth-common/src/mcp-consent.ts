import {
  MCP_WRITE_TOOLS_LEVEL_SCOPES,
  MCP_WRITE_TOOLS_POLICIES,
  writeToolsLevelScope,
  type McpWriteToolsPolicy,
} from "./mcp-oauth-settings";

/** A scope that names one rule to change something (`incident.incident.manage`). */
const isWriteRuleScope = (scope: string): boolean =>
  scope.endsWith(".operate") || scope.endsWith(".manage");

/**
 * The scopes of `scopes` that a connection at `level` holds: exactly the marker
 * of its level (when the client asked for it), and rules that change things only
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
  const marker = writeToolsLevelScope(level);
  return scopes.filter((scope) =>
    MCP_WRITE_TOOLS_LEVEL_SCOPES.includes(scope)
      ? scope === marker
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
  const level =
    MCP_WRITE_TOOLS_POLICIES.find((candidate) =>
      scopes.includes(writeToolsLevelScope(candidate)),
    ) ?? "none";
  return scopesAtWriteLevel({ scopes, level }).length === scopes.length
    ? undefined
    : "The approval allows changes but does not name one level for them.";
}
