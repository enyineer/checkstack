import {
  MCP_TOOLSET_PARAM,
  mcpOAuthSettingsSchema,
  OAUTH_TOKEN_TTL_BOUNDS,
  type McpOAuthSettings,
  type McpToolset,
} from "@checkstack/auth-common";
import { trimTrailingSlashes } from "@checkstack/common";

/**
 * Path the AI backend mounts its Streamable-HTTP MCP endpoint at
 * (`rpc.registerHttpHandler(mcpHandler, "/mcp")` under the `ai` plugin, see
 * `core/ai-backend/src/index.ts`).
 */
export const MCP_ENDPOINT_PATH = "/api/ai/mcp";

/** Absolute MCP endpoint URL for this instance (the full toolset). */
export function buildMcpEndpointUrl({ baseUrl }: { baseUrl: string }): string {
  return `${trimTrailingSlashes(baseUrl)}${MCP_ENDPOINT_PATH}`;
}

/**
 * The endpoint URL for a toolset: `full` is the plain endpoint, `compact`
 * appends `?toolset=compact` (core tools plus a call gateway, for clients that
 * load every listed tool into the model's context up front).
 */
export function buildMcpToolsetUrl({
  url,
  toolset,
}: {
  url: string;
  toolset: McpToolset;
}): string {
  return toolset === "full" ? url : `${url}?${MCP_TOOLSET_PARAM}=${toolset}`;
}

/** Why a client is set up with its toolset, shown under its setup. */
export const MCP_TOOLSET_NOTES: Record<McpToolset, string> = {
  full: "Uses the full toolset: this client loads tool definitions only when it needs them, so listing every tool costs no context.",
  compact:
    "Uses the compact toolset (?toolset=compact): this client loads every listed tool into the model's context, so only a few core tools are listed and the agent finds the rest on demand. It can still do everything.",
};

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

/** One copyable piece of a client's setup: a shell command or a config file. */
export interface McpClientSnippet {
  /** What the snippet is, e.g. "Command" or the config file path. */
  label: string;
  value: string;
}

/** How to connect one MCP client to this instance. */
export interface McpClientSetup {
  id: string;
  label: string;
  /** The toolset this client is set up with (see {@link MCP_TOOLSET_NOTES}). */
  toolset: McpToolset;
  /** One sentence on where the setup goes. */
  intro: string;
  snippets: McpClientSnippet[];
  /** How the OAuth sign-in is started in this client. */
  signIn: string;
}

/** The name every client registers this instance under. */
export const MCP_SERVER_NAME = "checkstack";

/**
 * Per-client setup for the "Connect an AI agent" card. Each entry follows the
 * client's own documentation; keep the user guide
 * (`docs/.../user-guide/guides/connect-an-mcp-client.md`) in step when changing
 * one.
 *
 * `url` is the plain endpoint. Claude Code gets it as is (its tool search loads
 * tool definitions on demand); every client that loads all listed tools up
 * front gets the compact-toolset URL, so connecting Checkstack does not fill
 * its context window.
 */
export function buildMcpClientSetups({
  url: fullUrl,
}: {
  url: string;
}): McpClientSetup[] {
  const url = buildMcpToolsetUrl({ url: fullUrl, toolset: "compact" });
  return [
    {
      id: "claude-code",
      label: "Claude Code",
      toolset: "full",
      intro: "Run this in your terminal.",
      snippets: [
        { label: "Command", value: buildClaudeMcpAddCommand({ url: fullUrl }) },
      ],
      signIn: `In Claude Code, run /mcp, select ${MCP_SERVER_NAME} and choose Authenticate. A browser window opens where you sign in and approve access.`,
    },
    {
      id: "opencode",
      label: "opencode",
      toolset: "compact",
      intro: "Add the server, then sign in.",
      snippets: [
        {
          label: "Add the server",
          value: `opencode mcp add ${MCP_SERVER_NAME} --url ${url}`,
        },
        { label: "Sign in", value: `opencode mcp auth ${MCP_SERVER_NAME}` },
      ],
      signIn:
        "The sign-in command opens a browser window where you sign in and approve access.",
    },
    {
      id: "codex",
      label: "Codex",
      toolset: "compact",
      intro: "Add this to ~/.codex/config.toml, then sign in.",
      snippets: [
        {
          label: "~/.codex/config.toml",
          value: `[mcp_servers.${MCP_SERVER_NAME}]\nurl = "${url}"`,
        },
        { label: "Sign in", value: `codex mcp login ${MCP_SERVER_NAME}` },
      ],
      signIn:
        "The login command opens a browser window where you sign in and approve access.",
    },
    {
      id: "vscode",
      label: "VS Code",
      toolset: "compact",
      intro: "Add this to .mcp.json in your workspace root.",
      snippets: [
        {
          label: ".mcp.json",
          value: JSON.stringify(
            { mcpServers: { [MCP_SERVER_NAME]: { type: "http", url } } },
            undefined,
            2,
          ),
        },
      ],
      signIn:
        "When VS Code starts the server it asks you to authenticate. Accept, then sign in and approve access in the browser.",
    },
    {
      id: "claude-apps",
      label: "Claude apps",
      toolset: "compact",
      intro:
        "In Claude on the web or desktop, open Customize, Connectors, choose Add, then Add custom connector. Paste this URL and pick OAuth as the sign-in method.",
      snippets: [{ label: "Server URL", value: url }],
      signIn:
        "Click Connect on the connector to sign in. Claude connects from the internet, so this only works when Checkstack is publicly reachable over HTTPS on port 443.",
    },
    {
      id: "other",
      label: "Other",
      toolset: "compact",
      intro:
        "Any client that supports the Streamable HTTP transport and OAuth connects with the endpoint URL. Use the compact endpoint unless the client loads tool definitions on demand, like Claude Code.",
      snippets: [
        { label: "Endpoint (compact toolset)", value: url },
        { label: "Endpoint (full toolset)", value: fullUrl },
      ],
      signIn:
        "The client finds the sign-in server from the endpoint and opens a browser window where you sign in and approve access.",
    },
  ];
}
