import React, { useMemo, useState } from "react";
import {
  CopyableValue,
  SegmentedControl,
  SettingsLink,
  QueryErrorState,
  SettingsSection,
} from "@checkstack/ui";
import { usePluginClient, useRuntimeConfig } from "@checkstack/frontend-api";
import {
  AuthApi,
  aiToolsSettingsPage,
  profileSettingsPage,
} from "@checkstack/auth-common";
import {
  buildMcpClientSetups,
  buildMcpEndpointUrl,
  MCP_TOOLSET_NOTES,
} from "./mcp-settings.logic";

/**
 * Per-client setup instructions for the MCP endpoint: one tab per client, each
 * with its copyable command or config file and how its sign-in starts. Shared
 * by the profile card (every user) and the AI tools settings page.
 */
export const McpClientSetupGuide: React.FC<{ url: string }> = ({ url }) => {
  const setups = useMemo(() => buildMcpClientSetups({ url }), [url]);
  const [activeId, setActiveId] = useState(setups[0]?.id ?? "");
  const active = setups.find((setup) => setup.id === activeId) ?? setups[0];

  return (
    <div className="space-y-4">
      {/* A segmented control, not tabs: this guide sits inside a settings
          section whose page already has the one tab row. */}
      <SegmentedControl
        ariaLabel="AI tool"
        options={setups.map(({ id, label }) => ({ value: id, label }))}
        value={active?.id ?? ""}
        onValueChange={setActiveId}
      />
      {active && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{active.intro}</p>
          {active.snippets.map((snippet) => (
            <div key={snippet.label} className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                {snippet.label}
              </p>
              <CopyableValue
                value={snippet.value}
                noun={snippet.label}
                multiline={snippet.value.includes("\n")}
              />
            </div>
          ))}
          <p className="text-sm text-muted-foreground">{active.signIn}</p>
          <p className="text-xs text-muted-foreground">
            {MCP_TOOLSET_NOTES[active.toolset]}
          </p>
        </div>
      )}
    </div>
  );
};

/**
 * "Connect an AI tool" on the profile page: lets any signed-in user connect
 * their own AI tool (Claude Code, opencode, Codex, ...) to the MCP server. Hidden
 * while the server is off, since there is nothing to connect to.
 */
export const ConnectAiAgentCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const { baseUrl } = useRuntimeConfig();
  const info = authClient.getMcpConnectionInfo.useGatedQuery({});

  if (info.state === "loading" || info.state === "idle") return;
  // Never a silent gap: the Profile page promises this section, so say why
  // there is nothing to set up when the server is off or the read failed.
  if (info.state !== "ready" || !info.data.enabled) {
    return (
      <SettingsSection id="ai-agents" title="Connect an AI tool">
        {info.state === "ready" ? (
          <p className="text-sm text-muted-foreground">
            AI tools cannot connect here yet. An administrator can turn this on
            in <SettingsLink page={aiToolsSettingsPage} />.
          </p>
        ) : info.state === "error" ? (
          <QueryErrorState
            compact
            error={info.error}
            resource="whether AI tools can connect"
            onRetry={() => void info.refetch()}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Your role does not let you connect AI tools.
          </p>
        )}
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      id="ai-agents"
      title="Connect an AI tool"
      description={
        <>
          It signs in as you and can never do more than you can. Disconnect it
          any time in{" "}
          <SettingsLink page={profileSettingsPage} section="sessions" />.
        </>
      }
    >
      <McpClientSetupGuide url={buildMcpEndpointUrl({ baseUrl })} />
    </SettingsSection>
  );
};
