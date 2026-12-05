import {
  mcpOAuthSettingsSchema,
  OAUTH_TOKEN_TTL_BOUNDS,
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
  return (Object.keys(draft) as (keyof McpOAuthSettings)[]).some(
    (key) => saved[key] !== draft[key],
  );
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 24 * 60 * 60;

/** The access token lifetime as the UI edits it (minutes). */
export const accessTokenTtlUnit = {
  label: "minutes",
  toUnit: (seconds: number) => seconds / SECONDS_PER_MINUTE,
  fromUnit: (minutes: number) => Math.round(minutes * SECONDS_PER_MINUTE),
};

/** The refresh token lifetime as the UI edits it (days). */
export const refreshTokenTtlUnit = {
  label: "days",
  toUnit: (seconds: number) => seconds / SECONDS_PER_DAY,
  fromUnit: (days: number) => Math.round(days * SECONDS_PER_DAY),
};

const FIELD_ERRORS: Partial<Record<keyof McpOAuthSettings, string>> = {
  accessTokenTtlSeconds: `Enter between ${accessTokenTtlUnit.toUnit(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.min,
  )} and ${accessTokenTtlUnit.toUnit(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.max,
  )} minutes.`,
  refreshTokenTtlSeconds: `Enter between 1 hour and ${refreshTokenTtlUnit.toUnit(
    OAUTH_TOKEN_TTL_BOUNDS.refreshToken.max,
  )} days.`,
};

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
      const key = field as keyof McpOAuthSettings;
      errors[key] = FIELD_ERRORS[key] ?? "Enter a whole number of 1 or more.";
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
