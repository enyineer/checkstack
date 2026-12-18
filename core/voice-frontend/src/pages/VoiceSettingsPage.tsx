import React from "react";
import { Link } from "react-router";
import { PhoneCall, Plus } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  useSettingsSectionShown,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  VoiceApi,
  voiceAccess,
  voiceResourceTypes,
  voiceRoutes,
  type CallFlowSummary,
} from "@checkstack/voice-common";
import {
  Badge,
  Button,
  EmptyState,
  QueryErrorState,
  SettingsPageLayout,
  SettingsSection,
  useConfirm,
} from "@checkstack/ui";
import { AssistantSection } from "../components/AssistantSection";
import { PronunciationsSection } from "../components/PronunciationsSection";
import { ProviderSection } from "../components/ProviderSection";
import { SpeechLibrarySection } from "../components/SpeechLibrarySection";

const scopeLabel = (flow: CallFlowSummary) =>
  flow.scope.kind === "global" ? "Global" : "Team";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(VoiceApi);
  const accessApi = useApi(accessApiRef);
  const confirm = useConfirm();
  const showFlows = useSettingsSectionShown("flows");
  const showProvider = useSettingsSectionShown("provider");
  const showSpeech = useSettingsSectionShown("speech");
  const showPronunciations = useSettingsSectionShown("pronunciations");
  const showAssistant = useSettingsSectionShown("assistant");

  const flowsRead = client.listCallFlows.useGatedQuery({});
  const readFlows = readyData(flowsRead)?.flows;
  const flows = React.useMemo(() => readFlows ?? [], [readFlows]);
  const flowIds = React.useMemo(() => flows.map((flow) => flow.id), [flows]);

  const create = accessApi.useProcedureAccess(VoiceApi.contract.createCallFlow);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: voiceAccess.callFlow.manage,
    objectType: voiceResourceTypes.callFlow,
    resourceIds: flowIds,
  });
  const remove = client.deleteCallFlow.useGatedMutation({
    toast: { ok: "Call flow deleted", fail: "Failed to delete the call flow" },
  });
  const makeDefault = client.updateCallFlow.useGatedMutation({
    toast: {
      ok: "Default flow changed",
      fail: "Failed to change the default flow",
    },
  });

  const newFlow = (
    <Button asChild>
      <Link to={resolveRoute(voiceRoutes.routes.newFlow)}>
        <Plus className="mr-1.5 h-4 w-4" aria-hidden />
        New call flow
      </Link>
    </Button>
  );

  return (
    <SettingsPageLayout
      title="Voice calls"
      createAction={create.allowed ? newFlow : undefined}
      loading={flowsRead.state === "loading"}
    >
      <div className="space-y-4">
        {showFlows && (
          <SettingsSection
            id="flows"
            title="Call flows"
            description="What a call says and what each key does. A team default wins over the global default."
          >
            {flowsRead.state === "error" && (
              <QueryErrorState
                error={flowsRead.error}
                resource="the call flows"
                onRetry={() => void flowsRead.refetch()}
              />
            )}
            {flowsRead.state === "denied" && (
              <p className="p-4 text-sm text-muted-foreground">
                You may not see call flows.
              </p>
            )}
            {flowsRead.state === "ready" && flows.length === 0 && (
              <EmptyState
                icon={<PhoneCall className="size-10" />}
                title="No call flows yet"
                description="Without a flow, calls speak the built-in text: press 1 to acknowledge, 2 to decline, 9 to repeat."
                actions={create.allowed ? newFlow : undefined}
                ownsCreateAction
              />
            )}
            {flowsRead.state === "ready" && flows.length > 0 && (
              <ul className="divide-y divide-border">
                {flows.map((flow) => {
                  const manage = canAccess(flow.id);
                  return (
                    <li
                      key={flow.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {flow.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {flow.nodeCount} node{flow.nodeCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      <Badge variant="outline">{scopeLabel(flow)}</Badge>
                      {flow.isDefault && <Badge>Default</Badge>}
                      <div className="flex gap-2">
                        {manage && !flow.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={makeDefault.isPending}
                            onClick={() =>
                              makeDefault.mutate({
                                id: flow.id,
                                isDefault: true,
                              })
                            }
                          >
                            Make default
                          </Button>
                        )}
                        <Button variant="secondary" size="sm" asChild>
                          <Link
                            to={resolveRoute(voiceRoutes.routes.editFlow, {
                              flowId: flow.id,
                            })}
                          >
                            {manage ? "Edit" : "View"}
                          </Link>
                        </Button>
                        {manage && !flow.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={remove.isPending}
                            onClick={async () => {
                              const ok = await confirm({
                                title: "Delete call flow",
                                description: `Delete "${flow.name}"? This cannot be undone.`,
                                confirmLabel: "Delete",
                                variant: "danger",
                              });
                              if (ok) remove.mutate({ id: flow.id });
                            }}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SettingsSection>
        )}

        {showProvider && (
          <SettingsSection
            id="provider"
            title="Voice provider"
            description="Which provider places the calls. Credentials are stored encrypted."
          >
            <div className="p-4">
              <ProviderSection />
            </div>
          </SettingsSection>
        )}

        {showSpeech && (
          <SettingsSection
            id="speech"
            title="Speech providers"
            description="The speech library: how calls speak and listen. Install an engine, connect your own server or choose a cloud option."
          >
            <div className="p-4">
              <SpeechLibrarySection />
            </div>
          </SettingsSection>
        )}

        {showPronunciations && (
          <SettingsSection
            id="pronunciations"
            title="Pronunciations"
            description="How calls say words of your own, such as product and team names."
          >
            <div className="p-4">
              <PronunciationsSection />
            </div>
          </SettingsSection>
        )}

        {showAssistant && (
          <SettingsSection
            id="assistant"
            title="Assistant"
            description="Which AI connection calls use to write speech and understand spoken answers."
          >
            <div className="p-4">
              <AssistantSection />
            </div>
          </SettingsSection>
        )}
      </div>
    </SettingsPageLayout>
  );
};

export const VoiceSettingsPage = wrapInSuspense(SettingsContent);
