import React, { useState } from "react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  StatusBadge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableValue,
  Input,
  Label,
  LoadingSpinner,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  toastError,
  useInitOnceForKey,
  useToast,
} from "@checkstack/ui";
import { AlertTriangle, Bot } from "lucide-react";
import { usePluginClient, useRuntimeConfig } from "@checkstack/frontend-api";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  AuthApi,
  MCP_OAUTH_SETTING_DESCRIPTIONS,
  mcpWriteToolsPolicySchema,
  OAUTH_TOKEN_TTL_BOUNDS,
  type McpOAuthSettings,
} from "@checkstack/auth-common";
import { OAuthClientsCard } from "./sessions/OAuthClientsCard";
import { McpClientSetupGuide } from "./ConnectAiAgentCard";
import {
  buildMcpEndpointUrl,
  buildMcpToolsetUrl,
  describeMcpServerState,
  isMcpSettingsDirty,
  MCP_WRITE_TOOLS_OPTIONS,
  validateMcpSettingsDraft,
  accessTokenTtlUnit,
  refreshTokenTtlUnit,
  type McpServerState,
} from "./mcp-settings.logic";

export interface McpServerTabProps {
  /** Caller holds `authAccess.strategies` (the rule the RPCs are gated on). */
  canManage: boolean;
}

const DEFAULT_DRAFT: McpOAuthSettings = {
  enabled: false,
  allowDynamicClientRegistration: false,
  dcrRateLimitMax: 5,
  dcrRateLimitWindowSeconds: 3600,
  writeTools: "all",
  accessTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  refreshTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
};

const STATE_BADGE: Record<
  McpServerState,
  { label: string; status: StatusOrNeutral }
> = {
  disabled: { label: "Disabled", status: "neutral" },
  enabled: { label: "Enabled", status: "up" },
  "enabled-open-registration": {
    label: "Enabled, open registration",
    status: "degraded",
  },
};

const ToggleRow: React.FC<{
  id: string;
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}> = ({ id, label, help, checked, disabled, onChange }) => (
  <div className="flex items-start justify-between gap-4">
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <p className="text-sm text-muted-foreground">{help}</p>
    </div>
    <Toggle
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      aria-label={label}
    />
  </div>
);

const NumberRow: React.FC<{
  id: string;
  label: string;
  help: string;
  value: number;
  error?: string;
  disabled: boolean;
  onChange: (value: number) => void;
}> = ({ id, label, help, value, error, disabled, onChange }) => (
  <div className="space-y-1">
    <Label htmlFor={id}>{label}</Label>
    <Input
      id={id}
      type="number"
      min={1}
      step={1}
      value={Number.isNaN(value) ? "" : value}
      disabled={disabled}
      onChange={(e) =>
        onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))
      }
      className="max-w-xs"
    />
    <p className="text-sm text-muted-foreground">{help}</p>
    {error && <p className="text-sm text-destructive">{error}</p>}
  </div>
);

/**
 * Admin settings for the AI platform's OAuth Authorization Server and MCP
 * endpoint (`/api/ai/mcp`). Reads and writes `getMcpOAuthSettings` /
 * `setMcpOAuthSettings`, both gated by `authAccess.strategies`; the parent only
 * mounts this tab for callers holding that rule.
 */
export const McpServerTab: React.FC<McpServerTabProps> = ({ canManage }) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const { baseUrl } = useRuntimeConfig();

  // gcTime 0: the editable draft is seeded once from this query, so a cached
  // pre-save snapshot must never be served to a re-opened tab.
  const { data: saved, isLoading } = authClient.getMcpOAuthSettings.useQuery(
    {},
    { enabled: canManage, gcTime: 0 },
  );

  const [draft, setDraft] = useState<McpOAuthSettings>(DEFAULT_DRAFT);
  useInitOnceForKey(saved, saved ? "mcp-settings-loaded" : null, setDraft);

  // The mutation invalidates the auth plugin's queries on success, so `saved`
  // (and the status badge derived from it) refreshes without a page reload.
  const saveMutation = authClient.setMcpOAuthSettings.useMutation({
    onSuccess: () => {
      toast.success("MCP server settings saved");
    },
    onError: (error) => {
      toastError(toast, "Failed to save MCP server settings", error);
    },
  });

  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground">
        You don't have access to manage the MCP server.
      </p>
    );
  }

  if (isLoading || !saved) {
    return (
      <div className="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    );
  }

  const endpointUrl = buildMcpEndpointUrl({ baseUrl });
  const { valid, errors } = validateMcpSettingsDraft({ draft });
  const dirty = isMcpSettingsDirty({ saved, draft });
  const badge = STATE_BADGE[describeMcpServerState({ settings: saved })];
  const busy = saveMutation.isPending;
  const update = (patch: Partial<McpOAuthSettings>) =>
    setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="space-y-4">
      <Card className="bg-card">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              MCP server
            </CardTitle>
            <StatusBadge status={badge.status} label={badge.label} />
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <p className="text-sm text-muted-foreground">
            Let AI clients (Claude Code, Claude Desktop, other MCP clients)
            connect to Checkstack over the Model Context Protocol. Each client
            signs in as a Checkstack user through OAuth and can only ever do
            what that user can do.
          </p>

          <ToggleRow
            id="mcp-enabled"
            label="Enable MCP server"
            help={MCP_OAUTH_SETTING_DESCRIPTIONS.enabled}
            checked={draft.enabled}
            disabled={busy}
            onChange={(enabled) => update({ enabled })}
          />

          <ToggleRow
            id="mcp-dcr"
            label="Allow dynamic client registration"
            help={MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration}
            checked={draft.allowDynamicClientRegistration}
            disabled={busy}
            onChange={(allowDynamicClientRegistration) =>
              update({ allowDynamicClientRegistration })
            }
          />

          {draft.allowDynamicClientRegistration && (
            <Alert variant="warning">
              <AlertIcon>
                <AlertTriangle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Open client registration</AlertTitle>
                <AlertDescription>
                  While dynamic client registration is on, any client that can
                  reach this instance can register itself (rate limited per IP
                  below). A registered client still needs a user to sign in and
                  approve it. You can turn registration off again once your
                  clients have registered: they keep working.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}

          <div className="space-y-1">
            <Label htmlFor="mcp-write-tools">Write tools</Label>
            <Select
              value={draft.writeTools}
              onValueChange={(value) => {
                const parsed = mcpWriteToolsPolicySchema.safeParse(value);
                if (parsed.success) update({ writeTools: parsed.data });
              }}
              disabled={busy}
            >
              <SelectTrigger id="mcp-write-tools" className="max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MCP_WRITE_TOOLS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">
              {MCP_OAUTH_SETTING_DESCRIPTIONS.writeTools}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberRow
              id="mcp-dcr-max"
              label="Registrations per IP"
              help={MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax}
              value={draft.dcrRateLimitMax}
              error={errors.dcrRateLimitMax}
              disabled={busy}
              onChange={(dcrRateLimitMax) => update({ dcrRateLimitMax })}
            />
            <NumberRow
              id="mcp-dcr-window"
              label="Rate-limit window (seconds)"
              help={MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitWindowSeconds}
              value={draft.dcrRateLimitWindowSeconds}
              error={errors.dcrRateLimitWindowSeconds}
              disabled={busy}
              onChange={(dcrRateLimitWindowSeconds) =>
                update({ dcrRateLimitWindowSeconds })
              }
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberRow
              id="mcp-access-ttl"
              label={`Access token lifetime (${accessTokenTtlUnit.label})`}
              help={MCP_OAUTH_SETTING_DESCRIPTIONS.accessTokenTtlSeconds}
              value={accessTokenTtlUnit.toUnit(draft.accessTokenTtlSeconds)}
              error={errors.accessTokenTtlSeconds}
              disabled={busy}
              onChange={(minutes) =>
                update({
                  accessTokenTtlSeconds: accessTokenTtlUnit.fromUnit(minutes),
                })
              }
            />
            <NumberRow
              id="mcp-refresh-ttl"
              label={`Refresh token lifetime (${refreshTokenTtlUnit.label})`}
              help={MCP_OAUTH_SETTING_DESCRIPTIONS.refreshTokenTtlSeconds}
              value={refreshTokenTtlUnit.toUnit(draft.refreshTokenTtlSeconds)}
              error={errors.refreshTokenTtlSeconds}
              disabled={busy}
              onChange={(days) =>
                update({
                  refreshTokenTtlSeconds: refreshTokenTtlUnit.fromUnit(days),
                })
              }
            />
          </div>
          <p className="text-sm text-muted-foreground">
            New lifetimes apply to tokens issued after saving; tokens already
            issued keep their expiry. Revoke a client below to end its access
            now.
          </p>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setDraft(saved)}
              disabled={!dirty || busy}
            >
              Discard
            </Button>
            <Button
              onClick={() => saveMutation.mutate(draft)}
              disabled={!dirty || !valid || busy}
            >
              {busy ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card">
        <CardHeader>
          <CardTitle>Connect a client</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>MCP endpoint</Label>
            <CopyableValue value={endpointUrl} label="MCP endpoint URL" />
            <p className="text-xs text-muted-foreground">
              Lists every tool. Best for clients that load tool definitions on
              demand, such as Claude Code.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Compact endpoint</Label>
            <CopyableValue
              value={buildMcpToolsetUrl({
                url: endpointUrl,
                toolset: "compact",
              })}
              label="Compact MCP endpoint URL"
            />
            <p className="text-xs text-muted-foreground">
              Lists only a few core tools; the agent finds and calls the rest on
              demand. Use it for clients that load every listed tool into the
              model&apos;s context, such as Claude on the web and desktop, VS
              Code, Codex and opencode.
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            {saved.enabled
              ? "Every signed-in user finds these instructions on their Profile page, under Connect an AI agent."
              : "Enable the MCP server and save before connecting a client; until then the endpoint is not served."}
          </p>
          <McpClientSetupGuide url={endpointUrl} />
        </CardContent>
      </Card>

      <OAuthClientsCard />
    </div>
  );
};
