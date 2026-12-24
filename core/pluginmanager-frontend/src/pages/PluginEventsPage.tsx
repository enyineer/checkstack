import React from "react";
import { History } from "lucide-react";
import {
  SettingsPageLayout,
  DataTable,
  type ListColumns,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  timeColumn,
  IdText,
  FormError,
  NoValue,
} from "@checkstack/ui";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  installEventStatusToKind,
  pluginManagerAccess,
  type InstallEvent,
} from "@checkstack/pluginmanager-common";

const PluginEventsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    pluginManagerAccess.view,
  );
  const eventsRead = client.listEvents.useGatedQuery({ limit: 200 });

  if (accessLoading) {
    return (
      <SettingsPageLayout width="table" title="Plugin events" loading allowed={allowed}>
        <div />
      </SettingsPageLayout>
    );
  }

  const columns: ListColumns<InstallEvent> = {
    name: {
      id: "plugin",
      text: (e) => e.pluginName ?? "No plugin",
      description: (e) => (
        <>
          {e.action} - <code className="text-xs">{e.phase}</code>
        </>
      ),
    },
    status: {
      sortValue: (e) => e.status,
      filterValue: (e) => e.status,
      value: (e) => ({
        status: installEventStatusToKind({ status: e.status }),
        word: e.status,
      }),
    },
    facts: [
      {
        id: "instance",
        header: "Instance",
        priority: "low",
        card: true,
        width: "10rem",
        sortValue: (e) => e.instanceId,
        searchValue: (e) => `${e.instanceId} ${e.action} ${e.phase}`,
        cell: (e) => <IdText value={e.instanceId} />,
      },
      {
        id: "error",
        header: "Error",
        priority: "medium",
        card: true,
        width: "16rem",
        searchValue: (e) => e.error ?? "",
        cell: (e) =>
          e.error ? (
            <FormError live={false} className="line-clamp-3 text-xs">
              {e.error}
            </FormError>
          ) : (
            <NoValue word="None" />
          ),
      },
      timeColumn<InstallEvent>({
        id: "when",
        header: "Occurred",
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
      description="Installs, removals and load errors, newest first."
      allowed={allowed}
      loading={false}
    >
      <div id="section-events" className="scroll-mt-4">
      <QueryBoundary
        query={eventsRead}
        resource="plugin events"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
        isEmpty={(data) => data.events.length === 0}
        empty={
          <EmptyState
            icon={<History className="w-12 h-12" />}
            title="No plugin events yet"
            description="Installs, removals and load errors show up here, newest first. Check here when a new plugin does not appear where you expect it."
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
