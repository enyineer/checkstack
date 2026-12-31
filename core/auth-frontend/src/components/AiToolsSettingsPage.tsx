import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import {
  CopyableValue,
  FormRow,
  LoadingSpinner,
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  useRuntimeConfig,
} from "@checkstack/frontend-api";
import { AuthApi, mcpOAuthSettings } from "@checkstack/auth-common";
import { OAuthClientsCard } from "./sessions/OAuthClientsCard";
import { McpClientSetupGuide } from "./ConnectAiAgentCard";
import { buildMcpEndpointUrl, buildMcpToolsetUrl } from "./mcp-settings.logic";

/**
 * Settings > Organization > AI tools: whether AI tools may connect, the most
 * they may change, how to connect one and which are connected. They connect
 * through the MCP endpoint (`/api/ai/mcp`); people only need that word when a
 * tool asks for it. Gated on the procedures the page calls.
 */
export const AiToolsSettingsPage: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(AuthApi.contract.setMcpOAuthSettings);
  const { baseUrl } = useRuntimeConfig();

  // `gcTime: 0`: the form seeds from this query once, so a re-opened page
  // never starts from a cached pre-save snapshot.
  const savedRead = authClient.getMcpOAuthSettings.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const saveMutation = authClient.setMcpOAuthSettings.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the AI tool settings" },
  });
  const endpointUrl = buildMcpEndpointUrl({ baseUrl });

  return (
    <SettingsPageLayout title="AI tools" loading={gate.loading} allowed={gate.allowed}>
      {/* The form only opens on the saved values: a failed read must not offer
          to save the defaults over them. */}
      <QueryBoundary
        query={savedRead}
        resource="the AI tool settings"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
      >
        {(saved) => (
          <div className="space-y-4">
            <SettingsSection
              id="connections"
              title="Connections"
              description="Claude Code, Claude Desktop and similar tools sign in as a person and can never do more than that person can."
            >
              <SettingsForm
                id="field-ai-tools"
                settings={mcpOAuthSettings}
                value={saved}
                onSave={(value) => saveMutation.mutateAsync(value)}
                pending={saveMutation.isPending}
              />
            </SettingsSection>
            {saved.enabled && (
              <>
                <SettingsSection
                  id="connect"
                  title="Connect an AI tool"
                  description="Everybody finds these steps on their own profile too."
                >
                  <div className="space-y-4">
                    <McpClientSetupGuide url={endpointUrl} />
                    <FormRow
                      label="Address (MCP)"
                      group
                      hint="For tools that look up what they need, such as Claude Code."
                    >
                      <CopyableValue value={endpointUrl} noun="MCP address" />
                    </FormRow>
                    <FormRow
                      label="Short address (MCP)"
                      group
                      hint="For tools that read the whole list at the start. They get a short list and find the rest when they need it."
                    >
                      <CopyableValue
                        value={buildMcpToolsetUrl({ url: endpointUrl, toolset: "compact" })}
                        noun="short MCP address"
                      />
                    </FormRow>
                  </div>
                </SettingsSection>
                <OAuthClientsCard />
              </>
            )}
          </div>
        )}
      </QueryBoundary>
    </SettingsPageLayout>
  );
};
