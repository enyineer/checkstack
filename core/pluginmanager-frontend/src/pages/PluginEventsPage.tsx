import React from "react";
import { History } from "lucide-react";
import {
  SettingsPageLayout,
  SettingsSection,
  DataTable,
  type DataTableColumn,
  EmptyState,
  ListEmptyState,
  LoadingSpinner,
  QueryBoundary,
  StatusBadge,
  DateTimeText,
  formatDateTime,
  IdText,
  Panel,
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
  type InstallEventStatus,
} from "@checkstack/pluginmanager-common";

/**
 * A lifecycle event's status as a Porcelain glyph + word via the common
 * `installEventStatusToKind` mapper: succeeded up, failed down, started a
 * neutral word (no spinner - it is a recorded event, not live progress).
 */
const PluginEventStatus: React.FC<{ status: InstallEventStatus }> = ({
  status,
}) => (
  <StatusBadge
    size="sm"
    status={installEventStatusToKind({ status })}
    label={status}
  />
);

const PluginEventsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    pluginManagerAccess.view,
  );
  const eventsRead = client.listEvents.useGatedQuery({ limit: 200 });

  if (accessLoading) {
    return (
      <SettingsPageLayout title="Plugin events" loading allowed={allowed}>
        <div />
      </SettingsPageLayout>
    );
  }

  const columns: DataTableColumn<InstallEvent>[] = [
    {
      id: "when",
      header: "When",
      cellClassName: "font-mono text-xs text-muted-foreground tabular-nums",
      sortValue: (e) => new Date(e.createdAt).getTime(),
      searchValue: (e) => formatDateTime(e.createdAt),
      cell: (e) => <DateTimeText value={e.createdAt} mode="datetime" />,
    },
    {
      id: "plugin",
      header: "Plugin",
      cellClassName: "font-medium text-foreground",
      sortValue: (e) => e.pluginName ?? "",
      searchValue: (e) => e.pluginName ?? "",
      cell: (e) => e.pluginName ?? "—",
    },
    {
      id: "action",
      header: "Action",
      sortValue: (e) => e.action,
      searchValue: (e) => e.action,
      cell: (e) => e.action,
    },
    {
      id: "phase",
      header: "Phase",
      sortValue: (e) => e.phase,
      searchValue: (e) => e.phase,
      cell: (e) => <code className="text-xs">{e.phase}</code>,
    },
    {
      id: "status",
      header: "Status",
      sortValue: (e) => e.status,
      searchValue: (e) => e.status,
      cell: (e) => <PluginEventStatus status={e.status} />,
    },
    {
      id: "instance",
      header: "Instance",
      cellClassName: "text-xs text-muted-foreground",
      sortValue: (e) => e.instanceId,
      searchValue: (e) => e.instanceId,
      cell: (e) => e.instanceId,
    },
    {
      id: "error",
      header: "Error",
      cellClassName: "max-w-xs",
      searchValue: (e) => e.error ?? "",
      cell: (e) =>
        e.error ? (
          // ui-kit-allow: field-error-p a table cell value, not a form error: FormError's role="alert" would announce every row
          <span className="block truncate text-xs text-status-down-text">
            {e.error}
          </span>
        ) : (
          ""
        ),
    },
  ];

  return (
    <SettingsPageLayout
      title="Plugin events"
      description="Install, uninstall and load events of every plugin, newest first."
      allowed={allowed}
    >
      <SettingsSection
        id="events"
        title="Lifecycle events"
        description="Installs, removals and load errors, newest first."
      >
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
          data={data.events}
          columns={columns}
          getRowId={(e) => e.id}
          defaultSort={{ columnId: "when", direction: "desc" }}
          searchPlaceholder="Search events..."
          // Inside the opaque SettingsSection: no second panel surface.
          surface={false}
          noResultsState={
            <ListEmptyState
              resource="plugin events"
              description="No plugin events match the current search."
            />
          }
          renderMobileCard={(e) => (
            <div className="flex flex-col rounded-lg border border-border bg-card p-[var(--d-pad)]">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-foreground truncate">
                  {e.pluginName ?? "—"}
                </span>
                <PluginEventStatus status={e.status} />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {e.action} - <code className="text-xs">{e.phase}</code>
              </div>
              <div className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                {formatDateTime(e.createdAt)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Instance: <IdText value={e.instanceId} />
              </div>
              {e.error && (
                <Panel
                  tone="inset"
                  padding="sm"
                  className="mt-2 break-words text-xs text-status-down-text"
                >
                  {e.error}
                </Panel>
              )}
            </div>
          )}
        />
        )}
      </QueryBoundary>
      </SettingsSection>
    </SettingsPageLayout>
  );
};

export const PluginEventsPage = wrapInSuspense(PluginEventsPageContent);
