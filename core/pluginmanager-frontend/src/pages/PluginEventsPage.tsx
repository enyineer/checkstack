import React from "react";
import { History } from "lucide-react";
import {
  SettingsPageLayout,
  DataTable,
  type ListColumns,
  EmptyState,
  QueryBoundary,
  timeColumn,
  IdText,
  NoValue,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  installEventStatusToKind,
  pluginManagerAccess,
  pluginTitle,
  type InstallEvent,
} from "@checkstack/pluginmanager-common";
import {
  codeIn,
  EVENT_STATUS_WORD,
  eventStepText,
} from "../components/pluginDisplay.logic";
import { ProblemReport } from "../components/PluginProblems";
import { usePluginTitles } from "../components/usePluginTitles";

const PluginEventsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    pluginManagerAccess.view,
  );
  const eventsRead = client.listEvents.useGatedQuery({ limit: 200 });
  // false-all-clear-safe: the list only supplies names; without it a plugin is named after its package.
  const plugins = readyData(client.list.useGatedQuery())?.plugins;
  const titles = usePluginTitles({ plugins });
  const titleOf = ({ pluginName }: InstallEvent): string =>
    pluginName === null
      ? "Unknown plugin"
      : pluginTitle({
          packageName: pluginName,
          declaredPluginId: plugins?.find(({ name }) => name === pluginName)?.metadata
            ?.checkstack?.pluginId,
          titles,
        });

  const columns: ListColumns<InstallEvent> = {
    name: {
      id: "plugin",
      text: titleOf,
      description: eventStepText,
    },
    status: {
      sortValue: (e) => EVENT_STATUS_WORD[e.status],
      filterValue: (e) => EVENT_STATUS_WORD[e.status],
      value: (e) => ({
        status: installEventStatusToKind({ status: e.status }),
        word: EVENT_STATUS_WORD[e.status],
      }),
    },
    facts: [
      {
        id: "server",
        header: "Server",
        priority: "low",
        card: true,
        width: "10rem",
        sortValue: (e) => e.instanceId,
        searchValue: (e) => `${e.instanceId} ${e.pluginName ?? ""} ${eventStepText(e)}`,
        cell: (e) => <IdText value={e.instanceId} />,
      },
      {
        id: "error",
        header: "Problem",
        priority: "medium",
        card: true,
        width: "16rem",
        searchValue: (e) => e.error ?? "",
        cell: (e) =>
          e.error ? (
            <ProblemReport report={e.error} code={codeIn(e.error)} />
          ) : (
            <NoValue word="None" />
          ),
      },
      timeColumn<InstallEvent>({
        id: "when",
        header: "Time",
        value: (e) => e.createdAt,
        mode: "datetime",
        priority: "high",
      }),
    ],
  };

  return (
    <SettingsPageLayout
      width="table"
      title="Plugin events"
      description="Every step of installing and uninstalling plugins, newest first."
      allowed={allowed}
      loading={accessLoading}
    >
      <div id="section-events" className="scroll-mt-4">
        <QueryBoundary
          query={eventsRead}
          resource="plugin events"
          kind="table"
          isEmpty={(data) => data.events.length === 0}
          empty={
            <EmptyState
              icon={<History className="w-12 h-12" />}
              title="No plugin events yet"
              description="When you install or uninstall a plugin, every step shows up here. Look here when a new plugin does not appear."
            />
          }
        >
          {(data) => (
            <DataTable
              noun={{ singular: "plugin event", plural: "plugin events" }}
              data={data.events}
              columns={columns}
              getRowId={(e) => e.id}
              defaultSort={{ columnId: "when", direction: "desc" }}
            />
          )}
        </QueryBoundary>
      </div>
    </SettingsPageLayout>
  );
};

export const PluginEventsPage = wrapInSuspense(PluginEventsPageContent);
