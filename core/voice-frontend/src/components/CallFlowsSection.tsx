import React from "react";
import { Link } from "react-router";
import { CircleCheck, PhoneCall, Plus } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  CHANGES_SAVED,
  countLabel,
  doneText,
  resolveRoute,
} from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import {
  VoiceApi,
  voiceAccess,
  voiceResourceTypes,
  voiceRoutes,
  type CallFlowSummary,
  FLOW_LANGUAGE_LABELS,
} from "@checkstack/voice-common";
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  useConfirm,
  usePageCreateAction,
  type ListColumns,
} from "@checkstack/ui";
import { flowDefaultLabel, flowScopeLabel } from "../flow-scope.logic";

const editHref = ({ flowId }: { flowId: string }) =>
  resolveRoute(voiceRoutes.routes.editFlow, { flowId });

/**
 * The list of call flows, in the "Call flows" section of the voice call
 * settings. Its "New call flow" button stands in the page header while this
 * section is open. A row opens the builder for somebody who may change the
 * flow; the builder is an editor only, so other people read the name.
 */
export function CallFlowsSection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const accessApi = useApi(accessApiRef);
  const confirm = useConfirm();

  // Names only label who uses a flow: an unreadable team list falls back to "A team".
  const authClient = usePluginClient(AuthApi);
  const teams = readyData(authClient.getTeams.useGatedQuery());
  const teamNames = React.useMemo(
    () => new Map((teams ?? []).map((team) => [team.id, team.name])),
    [teams],
  );

  const read = client.listCallFlows.useGatedQuery({});
  const flows = React.useMemo(() => readyData(read)?.flows ?? [], [read]);
  const flowIds = React.useMemo(() => flows.map((flow) => flow.id), [flows]);

  const create = accessApi.useProcedureAccess(VoiceApi.contract.createCallFlow);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: voiceAccess.callFlow.manage,
    objectType: voiceResourceTypes.callFlow,
    resourceIds: flowIds,
  });
  const remove = client.deleteCallFlow.useGatedMutation({
    toast: {
      ok: doneText({ thing: "Call flow", done: "deleted" }),
      fail: "Could not delete the call flow",
    },
  });
  const makeDefault = client.updateCallFlow.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not change the default flow" },
  });
  const requestDelete = async ({ flow }: { flow: CallFlowSummary }) => {
    const ok = await confirm.confirmDelete({
      type: "call flow",
      name: flow.name,
      loses:
        "Escalation policies that use it go back to the default call flow.",
    });
    if (ok) remove.mutate({ id: flow.id });
  };

  const newFlow = (
    <Button asChild>
      <Link to={resolveRoute(voiceRoutes.routes.newFlow)}>
        <Plus className="mr-2 h-4 w-4" aria-hidden />
        New call flow
      </Link>
    </Button>
  );
  usePageCreateAction(create.allowed && newFlow);

  const columns: ListColumns<CallFlowSummary> = {
    name: {
      text: (flow) => flow.name,
      to: (flow) =>
        canAccess(flow.id) ? editHref({ flowId: flow.id }) : undefined,
      badge: (flow) => (
        <>
          {flow.isDefault && (
            <Badge variant="secondary">
              {flowDefaultLabel({ flow, teamNames })}
            </Badge>
          )}
          {flow.language !== "en" && (
            <Badge variant="outline">{FLOW_LANGUAGE_LABELS[flow.language]}</Badge>
          )}
        </>
      ),
    },
    facts: [
      {
        id: "used-by",
        header: "Used by",
        priority: "high",
        card: true,
        width: "10rem",
        cell: (flow) => flowScopeLabel({ flow, teamNames }),
        sortValue: (flow) => flowScopeLabel({ flow, teamNames }),
        searchValue: (flow) => flowScopeLabel({ flow, teamNames }),
      },
      {
        id: "steps",
        header: "Length",
        priority: "medium",
        card: true,
        cell: (flow) =>
          countLabel({ count: flow.nodeCount, singular: "step" }),
        sortValue: (flow) => flow.nodeCount,
      },
    ],
    actions: (flow) =>
      canAccess(flow.id)
        ? {
            primary: { kind: "edit", to: editHref({ flowId: flow.id }) },
            more: [
              {
                label: "Make default",
                icon: CircleCheck,
                onClick: () =>
                  makeDefault.mutate({ id: flow.id, isDefault: true }),
                ...(flow.isDefault
                  ? { disabledReason: "This is the default flow." }
                  : {}),
              },
              {
                kind: "delete",
                onClick: () => void requestDelete({ flow }),
                ...(flow.isDefault && flow.scope.kind === "global"
                  ? { disabledReason: "Make another flow the default first." }
                  : {}),
              },
            ],
          }
        : undefined,
  };

  return (
    <QueryBoundary
      query={read}
      resource="the call flows"
      loading={
        <div className="flex justify-center p-12">
          <LoadingSpinner />
        </div>
      }
    >
      {() => (
        <DataTable
          noun={{ singular: "call flow", plural: "call flows" }}
          data={flows}
          columns={columns}
          getRowId={(flow) => flow.id}
          emptyState={
            <EmptyState
              ownsCreateAction
              icon={<PhoneCall className="size-10" />}
              title="No call flows yet"
              description="A call flow is what people hear when Checkstack calls, and what happens when they press a key. Until you create one, calls use the built-in text: press 1 to acknowledge, 2 to escalate, 9 to repeat."
              actions={create.allowed ? newFlow : undefined}
            />
          }
        />
      )}
    </QueryBoundary>
  );
}
