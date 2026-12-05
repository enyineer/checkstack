import {
  mcpOAuthSettingsSchema,
  type McpOAuthSettings,
} from "@checkstack/auth-common";

/**
 * Path the AI backend mounts its Streamable-HTTP MCP endpoint at
 * (`rpc.registerHttpHandler(mcpHandler, "/mcp")` under the `ai` plugin, see
 * `core/ai-backend/src/index.ts`).
 */
export const MCP_ENDPOINT_PATH = "/api/ai/mcp";

/** Absolute MCP endpoint URL for this instance. */
export function buildMcpEndpointUrl({ baseUrl }: { baseUrl: string }): string {
  return `${baseUrl.replace(/\/+$/, "")}${MCP_ENDPOINT_PATH}`;
}

/** The Claude Code CLI one-liner that registers this instance as an MCP server. */
export function buildClaudeMcpAddCommand({ url }: { url: string }): string {
  return `claude mcp add --transport http checkstack ${url}`;
}

/** Whether the editable draft differs from the last saved settings. */
export function isMcpSettingsDirty({
  saved,
  draft,
}: {
  saved: McpOAuthSettings | undefined;
  draft: McpOAuthSettings;
}): boolean {
  if (!saved) return false;
  return (
    saved.enabled !== draft.enabled ||
    saved.allowDynamicClientRegistration !==
      draft.allowDynamicClientRegistration ||
    saved.dcrRateLimitMax !== draft.dcrRateLimitMax ||
    saved.dcrRateLimitWindowSeconds !== draft.dcrRateLimitWindowSeconds ||
    saved.writeTools !== draft.writeTools
  );
}

export type McpSettingsFieldErrors = Partial<
  Record<keyof McpOAuthSettings, string>
>;

/**
 * Validate a draft against the RPC contract schema, so the UI rejects exactly
 * what `setMcpOAuthSettings` would reject.
 */
export function validateMcpSettingsDraft({
  draft,
}: {
  draft: McpOAuthSettings;
}): { valid: boolean; errors: McpSettingsFieldErrors } {
  const result = mcpOAuthSettingsSchema.safeParse(draft);
  if (result.success) return { valid: true, errors: {} };
  const errors: McpSettingsFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && field in draft) {
      errors[field as keyof McpOAuthSettings] = "Enter a whole number of 1 or more.";
    }
  }
  return { valid: false, errors };
}

/** Label for each write-tools policy (the select options). */
export const MCP_WRITE_TOOLS_OPTIONS: ReadonlyArray<{
  value: McpOAuthSettings["writeTools"];
  label: string;
}> = [
  { value: "none", label: "None (read-only)" },
  { value: "non-destructive", label: "Non-destructive (create and update)" },
  { value: "all", label: "All (including delete and revoke)" },
];

export type McpServerState =
  | "disabled"
  | "enabled"
  | "enabled-open-registration";

/** Summarise the SAVED settings for the status badge. */
export function describeMcpServerState({
  settings,
}: {
  settings: McpOAuthSettings;
}): McpServerState {
  if (!settings.enabled) return "disabled";
  return settings.allowDynamicClientRegistration
    ? "enabled-open-registration"
    : "enabled";
}
