import React from "react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  StatusBadge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableValue,
  Label,
  SettingsForm,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { AlertTriangle, Bot } from "lucide-react";
import {
  readyData,
  usePluginClient,
  useRuntimeConfig,
} from "@checkstack/frontend-api";
import type { StatusOrNeutral } from "@checkstack/common";
import { AuthApi, mcpOAuthSettings } from "@checkstack/auth-common";
import { OAuthClientsCard } from "./sessions/OAuthClientsCard";
import { McpClientSetupGuide } from "./ConnectAiAgentCard";
import {
  buildMcpEndpointUrl,
  buildMcpToolsetUrl,
  describeMcpServerState,
  type McpServerState,
} from "./mcp-settings.logic";

export interface McpServerTabProps {
  /** Caller holds `authAccess.strategies` (the rule the RPCs are gated on). */
  canManage: boolean;
}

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

/**
 * Admin settings for the AI platform's OAuth Authorization Server and MCP
 * endpoint (`/api/ai/mcp`). Reads and writes `getMcpOAuthSettings` /
 * `setMcpOAuthSettings`, both gated by `authAccess.strategies`; the parent only
 * mounts this tab for callers holding that rule.
 */
export const McpServerTab: React.FC<McpServerTabProps> = ({ canManage }) => {
  const authClient = usePluginClient(AuthApi);
  const { baseUrl } = useRuntimeConfig();

  // `gcTime: 0`: the form seeds from this query once, so a re-opened tab
  // never starts from a cached pre-save snapshot.
  const savedRead = authClient.getMcpOAuthSettings.useGatedQuery(
    {},
    { enabled: canManage, gcTime: 0 },
  );
  const saved = readyData(savedRead);

  // The mutation invalidates the auth plugin's queries on success, so `saved`
  // (and the status badge derived from it) refreshes without a page reload.
  const saveMutation = authClient.setMcpOAuthSettings.useMutation({
    toast: { ok: "MCP server settings saved", fail: "Failed to save MCP server settings" },
  });

  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground">
        You don't have access to manage the MCP server.
      </p>
    );
  }

  const endpointUrl = buildMcpEndpointUrl({ baseUrl });
  const badge = saved
    ? STATE_BADGE[describeMcpServerState({ settings: saved })]
    : undefined;

  return (
    <div className="space-y-4">
      <Card className="bg-card">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              MCP server
            </CardTitle>
            {badge && (
              <StatusBadge status={badge.status} label={badge.label} />
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <p className="text-sm text-muted-foreground">
            Let AI clients (Claude Code, Claude Desktop, other MCP clients)
            connect to Checkstack over the Model Context Protocol. Each client
            signs in as a Checkstack user through OAuth and can only ever do
            what that user can do.
          </p>

          {saved?.enabled && saved.allowDynamicClientRegistration && (
            <Alert variant="warning">
              <AlertIcon>
                <AlertTriangle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Open client registration</AlertTitle>
                <AlertDescription>
                  Any client that can reach this instance can register itself
                  (rate limited per IP). A registered client still needs a user
                  to sign in and approve it. You can turn registration off again
                  once your clients have registered: they keep working.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}

          {/* The form only opens on the saved values: a failed read must
              not offer to save the defaults over them. */}
          {savedRead.state === "error" ? (
            <QueryErrorState
              error={savedRead.error}
              onRetry={() => void savedRead.refetch()}
              resource="the MCP server settings"
            />
          ) : savedRead.state === "loading" ? (
            <div className="flex justify-center py-4">
              <LoadingSpinner />
            </div>
          ) : savedRead.state === "ready" ? (
            <SettingsForm
              id="field-mcp-server"
              settings={mcpOAuthSettings}
              value={saved}
              onSave={(value) => saveMutation.mutateAsync(value)}
              saving={saveMutation.isPending}
              saveLabel="Save MCP server settings"
            />
          ) : undefined}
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
            {saved?.enabled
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
