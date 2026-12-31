import { z } from "zod";
import { defineSettings, field, withConfigMeta } from "@checkstack/common";
import { authAccess } from "./access";

/**
 * Operator-facing help text for each MCP / OAuth Authorization Server setting.
 *
 * Single source of truth: the persisted settings schema
 * (`mcpOAuthSettings` below), the RPC contract it emits, and the admin UI all
 * read these strings, so the help text an admin sees can never drift from the
 * schema that is stored.
 */
export const MCP_OAUTH_SETTING_DESCRIPTIONS = {
  enabled:
    "Lets AI tools such as Claude connect to Checkstack. Every person still signs in and approves each connection.",
  allowDynamicClientRegistration:
    "Then nobody has to set up each tool here first. A person still has to sign in and approve it, and tools that were added keep working after you turn this off.",
  dcrRateLimitMax:
    "How many apps one network address may add in each counting window.",
  dcrRateLimitWindowSeconds:
    "How long the count runs before it starts again.",
  writeTools:
    "The most an AI tool may change, whatever it asks for. People choose a level when they approve a connection, and it is never higher than this one.",
  accessTokenTtlSeconds:
    "How long a connection works before the AI tool has to renew it, which it does by itself. A change applies to new connections.",
  refreshTokenTtlSeconds:
    "How long a connection that nobody uses keeps working. A change applies to new connections.",
} as const;

/** What the MCP server lets clients do beyond reading. */
export const MCP_WRITE_TOOLS_POLICIES = [
  "none",
  "non-destructive",
  "all",
] as const;
export const mcpWriteToolsPolicySchema = z.enum(MCP_WRITE_TOOLS_POLICIES);
export type McpWriteToolsPolicy = z.infer<typeof mcpWriteToolsPolicySchema>;

/** Labels of the write-tools policies, read by the settings form and agents. */
export const MCP_WRITE_TOOLS_LABELS = {
  none: {
    label: "Nothing",
    description: "AI tools can only look.",
  },
  "non-destructive": {
    label: "Create and change",
    description: "AI tools can create and change things, but never delete or revoke them.",
  },
  all: {
    label: "Everything, also delete",
    description: "AI tools can do everything the person who connected them can do.",
  },
} as const satisfies Record<
  McpWriteToolsPolicy,
  { label: string; description: string }
>;

/**
 * The OAuth scopes that carry a connection's chosen write level. A client is
 * granted EXACTLY ONE of them (plus its rule scopes): the consent screen picks
 * it, and it is read back from the token on every request, on every route. The
 * scopes are advertised in discovery, so a client requests all three and the
 * consent screen returns the one the user chose.
 *
 * `all` reuses the long-standing `checkstack:write` bundle scope, so a token
 * issued with it before the per-connection choice existed reads as `all` (see
 * {@link writeToolsLevelFromScopes}).
 */
export const MCP_WRITE_TOOLS_SCOPES = {
  none: "checkstack:write:none",
  "non-destructive": "checkstack:write:safe",
  all: "checkstack:write",
} as const satisfies Record<McpWriteToolsPolicy, string>;

/** Every write-level scope, in discovery order. */
export const MCP_WRITE_TOOLS_LEVEL_SCOPES: readonly string[] = [
  MCP_WRITE_TOOLS_SCOPES.none,
  MCP_WRITE_TOOLS_SCOPES["non-destructive"],
  MCP_WRITE_TOOLS_SCOPES.all,
];

/** The advertised scope of a level: with every rule to change something. */
export function writeToolsLevelScope(level: McpWriteToolsPolicy): string {
  return MCP_WRITE_TOOLS_SCOPES[level];
}

/**
 * Write levels for an app that names the rules it needs. They set how much the
 * connection may change and stand for no rule, where `checkstack:write` and
 * `checkstack:write:safe` stand for every rule to change something. An app asks
 * for one of them together with its rules (`catalog.system.manage`), so its
 * connection holds those rules and no others.
 *
 * Read-only needs none: `checkstack:write:none` stands for no rule already. They
 * are not advertised in discovery, because an MCP client asks for everything
 * that is.
 */
export const MCP_WRITE_LEVEL_ONLY_SCOPES = {
  "non-destructive": "checkstack:level:safe",
  all: "checkstack:level:all",
} as const satisfies Record<Exclude<McpWriteToolsPolicy, "none">, string>;

/** Every scope that names `level`: with every rule to change something, or alone. */
export function writeToolsLevelScopes(
  level: McpWriteToolsPolicy,
): readonly string[] {
  return level === "none"
    ? [MCP_WRITE_TOOLS_SCOPES.none]
    : [MCP_WRITE_TOOLS_SCOPES[level], MCP_WRITE_LEVEL_ONLY_SCOPES[level]];
}

/** Whether a scope names a write level, not a rule or an identity claim. */
export function isWriteToolsLevelScope(scope: string): boolean {
  return MCP_WRITE_TOOLS_POLICIES.some((level) =>
    writeToolsLevelScopes(level).includes(scope),
  );
}

/** The weakest write level that `scopes` name, if they name one. */
export function namedWriteToolsLevel(
  scopes: readonly string[],
): McpWriteToolsPolicy | undefined {
  return MCP_WRITE_TOOLS_POLICIES.find((level) =>
    writeToolsLevelScopes(level).some((scope) => scopes.includes(scope)),
  );
}

/**
 * The write level a token's granted scopes encode. Without a level scope it is
 * `none`: an approval that lets a connection change things always names its
 * level (`consentScopeProblem`), and a client can later ask for a part of what
 * was approved, without the marker and without a new question. The admin ceiling
 * caps the level either way.
 */
export function writeToolsLevelFromScopes(
  scopes: readonly string[],
): McpWriteToolsPolicy {
  return namedWriteToolsLevel(scopes) ?? "none";
}

/**
 * The effective write level of a connection: the lower of what the user chose
 * and the admin ceiling. `all` is the strongest, `none` the weakest.
 */
export function resolveEffectiveWriteTools({
  choice,
  ceiling,
}: {
  choice: McpWriteToolsPolicy;
  ceiling: McpWriteToolsPolicy;
}): McpWriteToolsPolicy {
  return MCP_WRITE_TOOLS_POLICIES.indexOf(choice) <=
    MCP_WRITE_TOOLS_POLICIES.indexOf(ceiling)
    ? choice
    : ceiling;
}

/** The levels a connection may choose under a ceiling, weakest first. */
export function writeToolsLevelsUpTo(
  ceiling: McpWriteToolsPolicy,
): McpWriteToolsPolicy[] {
  const ceilingIndex = MCP_WRITE_TOOLS_POLICIES.indexOf(ceiling);
  return MCP_WRITE_TOOLS_POLICIES.filter(
    (_level, index) => index <= ceilingIndex,
  );
}

/**
 * The MCP toolsets a client picks with `?toolset=` on the endpoint URL. `full`
 * lists every tool; `compact` lists only the core tools plus a call gateway,
 * for clients that load every listed tool into the model's context up front.
 * Shared by the MCP server (ai-backend) and the connect-a-client UI.
 */
export const MCP_TOOLSETS = ["full", "compact"] as const;
export const mcpToolsetSchema = z.enum(MCP_TOOLSETS);
export type McpToolset = z.infer<typeof mcpToolsetSchema>;
/** Query parameter that selects the toolset on the MCP endpoint URL. */
export const MCP_TOOLSET_PARAM = "toolset";

/** Default when the admin never chose: everything the principal may do. */
export const DEFAULT_MCP_WRITE_TOOLS_POLICY: McpWriteToolsPolicy = "all";

/**
 * Bounds and defaults for the OAuth token lifetimes (seconds). Shared by the
 * persisted config schema, the RPC schema and the admin UI.
 */
export const OAUTH_TOKEN_TTL_BOUNDS = {
  accessToken: { min: 5 * 60, max: 24 * 60 * 60, default: 60 * 60 },
  refreshToken: {
    min: 60 * 60,
    max: 365 * 24 * 60 * 60,
    default: 30 * 24 * 60 * 60,
  },
} as const;

/**
 * Zod schema of the access token lifetime (bounded, whole seconds; the
 * `min` / `max` literals are {@link OAUTH_TOKEN_TTL_BOUNDS}`.accessToken`).
 */
export const accessTokenTtlSecondsSchema = field.duration({
  label: "Access lifetime",
  description: MCP_OAUTH_SETTING_DESCRIPTIONS.accessTokenTtlSeconds,
  storedAs: "s",
  integer: true,
  presets: ["15m", "1h", "8h", "24h"],
  min: "5m",
  max: "24h",
  section: "server",
  advanced: true,
});

/**
 * Zod schema of the refresh token lifetime (bounded, whole seconds; the
 * `min` / `max` literals are {@link OAUTH_TOKEN_TTL_BOUNDS}`.refreshToken`).
 */
export const refreshTokenTtlSecondsSchema = field.duration({
  label: "Stay-connected lifetime",
  description: MCP_OAUTH_SETTING_DESCRIPTIONS.refreshTokenTtlSeconds,
  storedAs: "s",
  integer: true,
  presets: ["1d", "7d", "30d", "90d"],
  min: "1h",
  max: "365d",
  section: "server",
  advanced: true,
});

/**
 * The AI platform OAuth AS + MCP server settings: the persisted shape AND the
 * wire shape of `getMcpOAuthSettings` / `setMcpOAuthSettings`. Every field has
 * a default, so a row stored before a field existed still parses and keeps the
 * previous behavior (token lifetimes were added later with Better Auth's own
 * defaults, 1h / 30d). The field hints and
 * the sections declared below drive the Settings > AI tools form (`SettingsForm`).
 */
export const mcpOAuthSettingsSchema = z.object({
  enabled: field
    .boolean({
      label: "Let AI tools connect",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.enabled,
      section: "server",
    })
    .default(false),
  /**
   * The CEILING on tools that change data over MCP: the most any client may
   * get. A user picks the level for each connection on the consent screen, and
   * `min(choice, ceiling)` holds on every route: the RPC middleware enforces it
   * for each call made with the token, and the MCP server also hides the tools
   * above it. Read from shared config on every request, so a change takes effect
   * on every pod immediately.
   */
  writeTools: field
    .enum(MCP_WRITE_TOOLS_POLICIES, {
      label: "Most an AI tool may change",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.writeTools,
      labels: MCP_WRITE_TOOLS_LABELS,
      section: "server",
    })
    .default(DEFAULT_MCP_WRITE_TOOLS_POLICY),
  allowDynamicClientRegistration: field
    .boolean({
      label: "Let AI tools register themselves",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration,
      section: "server",
    })
    .default(false),
  /**
   * Enforced by a shared-Postgres counter (never in-memory) so the cap holds
   * across all pods.
   */
  // `.positive()` (not `min: 1`) keeps the released contract input exactly as
  // it was; the hints are attached to that schema instead of a builder's.
  dcrRateLimitMax: withConfigMeta(
    {
      schema: z
        .number()
        .int()
        .positive()
        .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax)
        .meta({ title: "Registrations per address" }),
      meta: { "x-section": "server", "x-advanced": true },
    },
  ).default(5),
  dcrRateLimitWindowSeconds: withConfigMeta(
    {
      schema: z
        .number()
        .int()
        .positive()
        .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitWindowSeconds)
        .meta({ title: "Counting window" }),
      meta: {
        "x-section": "server",
        "x-advanced": true,
        "x-duration": { storedAs: "s", presets: ["1m", "15m", "1h", "1d"], min: "1s" },
      },
    },
  ).default(3600),
  accessTokenTtlSeconds: accessTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  ),
  refreshTokenTtlSeconds: refreshTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
  ),
});

export type McpOAuthSettings = z.infer<typeof mcpOAuthSettingsSchema>;

/** Defaults of {@link mcpOAuthSettingsSchema}: off until an operator opts in. */
export const DEFAULT_MCP_OAUTH_SETTINGS: McpOAuthSettings = {
  enabled: false,
  allowDynamicClientRegistration: false,
  dcrRateLimitMax: 5,
  dcrRateLimitWindowSeconds: 3600,
  writeTools: DEFAULT_MCP_WRITE_TOOLS_POLICY,
  accessTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  refreshTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
};

/**
 * The MCP / OAuth Authorization Server settings. `id` is the PERSISTED config
 * id of the auth plugin's row; the platform serves the get / update
 * procedures and reloads authentication when a change is saved.
 */
export const mcpOAuthSettings = defineSettings({
  id: "ai.mcp-oauth",
  version: 1,
  schema: mcpOAuthSettingsSchema,
  default: DEFAULT_MCP_OAUTH_SETTINGS,
  access: authAccess.strategies,
  names: { get: "getMcpOAuthSettings", update: "setMcpOAuthSettings" },
  // A connected AI tool must not be able to raise its own ceiling.
  updateInteractiveOnly: true,
  ai: {
    get: {
      title: "Get AI tool settings",
      description:
        "Get the OAuth and MCP server settings: whether the MCP server is enabled, dynamic client registration and its rate limit, the write-tool cap and the token lifetimes.",
    },
    update: {
      title: "Update AI tool settings",
      description:
        "Change the OAuth and MCP server settings and reload authentication to apply them (for example enable the MCP server or cap the write tools). Only the fields you pass change.",
    },
  },
});
