/**
 * Provider Connections Page
 *
 * Manages site-wide connections for a specific integration provider.
 * Uses the provider's connectionSchema with DynamicForm for the configuration UI.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  Plus,
  Settings2,
  Trash2,
  TestTube2,
} from "lucide-react";
import {
  AccessDenied,
  QueryErrorState,
  SettingsPageLayout,
  SettingsSection,
  StatusBadge,
  ResultVerdictLine,
  Button,
  DynamicIcon,
  EmptyState,
  ListEmptyState,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  useToast,
  useConfirm,
  Spinner,
  type LucideIconName,
  formatDate,
} from "@checkstack/ui";
import { resolveRoute, simpleTestEnvelope } from "@checkstack/common";
import {
  accessApiRef,
  mergeReads,
  readyData,
  useApi,
  usePluginClient,
  useBreadcrumbLabel,
} from "@checkstack/frontend-api";
import {
  IntegrationApi,
  integrationContract,
  integrationRoutes,
  type ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import { presentConnectionStatus } from "../components/connectionStatus.logic";

export const ProviderConnectionsPage = () => {
  const { providerId } = useParams<{ providerId: string }>();

  const client = usePluginClient(IntegrationApi);
  const toast = useToast();
  const confirm = useConfirm();
  // Creating and editing a connection happen on their own page below this list.
  const navigate = useNavigate();
  const openCreate = () => {
    if (providerId) void navigate(resolveRoute(integrationRoutes.routes.connectionCreate, { providerId }));
  };
  const openEdit = (connection: ProviderConnectionRedacted) =>
    void navigate(
      resolveRoute(integrationRoutes.routes.connectionEdit, {
        providerId: connection.providerId,
        connectionId: connection.id,
      }),
    );

  // Test state
  const [testingId, setTestingId] = useState<string | undefined>();
  const [testResults, setTestResults] = useState<
    Record<string, { success: boolean; message?: string }>
  >({});

  // Queries using hooks
  const providersRead = client.listProviders.useGatedQuery({});
  const connectionsRead = client.listConnections.useGatedQuery(
    { providerId: providerId ?? "" },
    { enabled: !!providerId },
  );
  // The page renders from both reads: a failed or denied read shows an error
  // or access state below, never "Provider not found" / "No connections".
  const pageRead = mergeReads<unknown, null>({
    reads: [providersRead, connectionsRead],
    combine: () => null,
  });
  const providers = readyData(providersRead) ?? [];
  const connections = readyData(connectionsRead) ?? [];

  const loading = pageRead.state === "loading";
  const provider = providers.find((p) => p.qualifiedId === providerId);
  // The breadcrumb names the provider (Integrations / Webex), not a generic
  // "Connections".
  useBreadcrumbLabel({
    routeId: "integration.connections",
    label: provider?.displayName,
  });
  // Provider glyph used as the leading identity chip on each connection row.
  const providerIcon: LucideIconName =
    (provider?.icon as LucideIconName | undefined) ?? "Settings2";

  // The editor page saves; the list only needs its gates for the buttons.
  const accessApi = useApi(accessApiRef);
  const createAccess = accessApi.useProcedureAccess(integrationContract.createConnection);
  const updateAccess = accessApi.useProcedureAccess(integrationContract.updateConnection);

  const deleteMutation = client.deleteConnection.useGatedMutation({
    toast: { ok: "Connection deleted", fail: "Failed to delete connection" },
  });

  const testMutation = client.testConnection.useGatedMutation({
    toast: { fail: "Connection test failed" },
    onSuccess: (result, variables) => {
      setTestResults((prev) => ({
        ...prev,
        [variables.id]: result,
      }));
      if (result.success) {
        toast.success(result.message ?? "Connection test successful");
      } else {
        toast.error(result.message ?? "Connection test failed");
      }
      setTestingId(undefined);
    },
    onError: (_error, variables) => {
      setTestResults((prev) => ({
        ...prev,
        [variables.id]: { success: false, message: "Test failed" },
      }));
      setTestingId(undefined);
    },
  });

  const handleTest = (connectionId: string) => {
    setTestingId(connectionId);
    testMutation.mutate({ id: connectionId });
  };

  const openDeleteConfirm = async (connection: ProviderConnectionRedacted) => {
    const confirmed = await confirm({
      title: "Delete connection",
      description: `Are you sure you want to delete "${connection.name}"? This action cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id: connection.id });
  };

  const connectionActionGates: ConnectionActionGates = {
    test: testMutation.allowed,
    edit: updateAccess.allowed,
    delete: deleteMutation.allowed,
  };
  const canCreate = createAccess.allowed;

  const columns: DataTableColumn<ProviderConnectionRedacted>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (conn) => conn.name,
      searchValue: (conn) => conn.name,
      cell: (conn) => (
        <div className="flex items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-surface-inset text-muted-foreground">
            <DynamicIcon name={providerIcon} className="h-4 w-4" />
          </span>
          <span className="font-medium text-foreground">{conn.name}</span>
        </div>
      ),
    },
    {
      id: "created",
      header: "Created",
      sortValue: (conn) => new Date(conn.createdAt).getTime(),
      cellClassName: "text-xs text-muted-foreground",
      cell: (conn) => formatDate(conn.createdAt),
    },
    {
      id: "status",
      header: "Status",
      cell: (conn) => <ConnectionStatus testResult={testResults[conn.id]} />,
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (conn) => (
        <ConnectionActions
          connection={conn}
          isTesting={testingId === conn.id}
          can={connectionActionGates}
          onTest={handleTest}
          onEdit={openEdit}
          onDelete={(connection) => void openDeleteConfirm(connection)}
        />
      ),
    },
  ];

  if (!providerId) {
    return (
      <SettingsPageLayout title="Error">
        Missing provider ID
      </SettingsPageLayout>
    );
  }

  if (pageRead.state === "denied") {
    return (
      <SettingsPageLayout title="Connections">
        <AccessDenied />
      </SettingsPageLayout>
    );
  }
  if (pageRead.state === "error") {
    return (
      <SettingsPageLayout title="Connections">
        <QueryErrorState
          error={pageRead.error}
          resource="connections"
          onRetry={() => void pageRead.refetch()}
        />
      </SettingsPageLayout>
    );
  }

  if (!loading && !provider) {
    return (
      <SettingsPageLayout title="Provider not found">
        <EmptyState
          icon={<Settings2 className="h-12 w-12" />}
          title="Provider not found"
          description={`No provider found with ID: ${providerId}`}
        />
      </SettingsPageLayout>
    );
  }

  if (!loading && !provider?.hasConnectionSchema) {
    return (
      <SettingsPageLayout title={provider?.displayName ?? "Provider"}>
        <EmptyState
          icon={<Settings2 className="h-12 w-12" />}
          title="No connection management"
          description="This provider does not support site-wide connections"
        />
      </SettingsPageLayout>
    );
  }

  return (
    <SettingsPageLayout
      title={`${provider?.displayName ?? "Provider"} connections`}
      description="Site-wide connections for this integration provider."
      loading={loading}
      actions={
        canCreate ? (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4 mr-2" />
            New connection
          </Button>
        ) : undefined
      }
      emptyStateOwnsActions={canCreate && connections.length === 0}
    >
      <SettingsSection
        id="connections"
        title="Connections"
        description="Each connection holds the credentials and base configuration this provider needs. Automations and subscriptions pick one by name."
      >
      {connections.length === 0 ? (
        <EmptyState
          icon={
            <DynamicIcon
              name={
                (provider?.icon as LucideIconName | undefined) ?? "Settings2"
              }
              className="h-12 w-12"
            />
          }
          title="No connections configured"
          description={`A connection holds the credentials and base configuration that ${provider?.displayName ?? "this provider"} needs in order to deliver events from Checkstack. Once a connection exists automations and subscriptions can use it.`}
          steps={
            canCreate
              ? [
                  "Click “New connection” and fill in the credentials this provider needs.",
                  "Give the connection a name that says where it points (for example “Prod Jira” and “Sandbox Jira”).",
                  "Use the connection from an automation or an integration subscription.",
                ]
              : undefined
          }
          actions={
            canCreate ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4 mr-2" />
                New connection
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          data={connections}
          columns={columns}
          getRowId={(conn) => conn.id}
          searchPlaceholder="Search connections..."
          // Inside the opaque SettingsSection: no second panel surface.
          surface={false}
          noResultsState={
            <ListEmptyState
              resource="connections"
              description="No connections match your search."
            />
          }
          renderMobileCard={(conn) => {
            const testResult = testResults[conn.id];
            const isTesting = testingId === conn.id;

            return (
              <div className="rounded-lg border border-border bg-card p-[var(--d-pad)]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-surface-inset text-muted-foreground">
                      <DynamicIcon name={providerIcon} className="h-4 w-4" />
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-foreground">
                        {conn.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(conn.createdAt)}
                      </span>
                    </div>
                  </div>
                  <ConnectionStatus testResult={testResult} />
                </div>
                <div className="mt-3 flex justify-end">
                  <ConnectionActions
                    connection={conn}
                    isTesting={isTesting}
                    can={connectionActionGates}
                    onTest={handleTest}
                    onEdit={openEdit}
                    onDelete={(connection) => void openDeleteConfirm(connection)}
                  />
                </div>
              </div>
            );
          }}
        />
      )}

      </SettingsSection>


    </SettingsPageLayout>
  );
};

interface ConnectionStatusProps {
  testResult: { success: boolean; message?: string } | undefined;
}

/**
 * Shared connection status indicator, rendered in both the desktop table cell
 * and the mobile card: a neutral "Untested" word before any test runs,
 * "Connected" (up) on success and "Failed" (down) on failure, each as a
 * Porcelain status glyph plus word. A failure adds the ResultVerdictLine
 * with the reason.
 */
const ConnectionStatus = ({ testResult }: ConnectionStatusProps) => {
  const { label, status } = presentConnectionStatus({ testResult });
  if (!testResult || testResult.success || !testResult.message) {
    return <StatusBadge size="sm" status={status} label={label} />;
  }
  // A failed test keeps its reason on the row, not only in a toast.
  return (
    <div className="flex flex-col gap-1">
      <StatusBadge size="sm" status={status} label={label} />
      <ResultVerdictLine
        subject="Connection test"
        className="text-xs"
        result={simpleTestEnvelope({ success: false, message: testResult.message })}
      />
    </div>
  );
};

/** Which per-connection actions the caller may use (from the procedure gates). */
interface ConnectionActionGates {
  test: boolean;
  edit: boolean;
  delete: boolean;
}

interface ConnectionActionsProps {
  connection: ProviderConnectionRedacted;
  can: ConnectionActionGates;
  isTesting: boolean;
  onTest: (connectionId: string) => void;
  onEdit: (connection: ProviderConnectionRedacted) => void;
  onDelete: (connection: ProviderConnectionRedacted) => void;
}

/**
 * Shared per-connection action buttons, rendered in both the desktop table
 * cell and the mobile card so action availability stays consistent.
 */
const ConnectionActions = ({
  connection,
  can,
  isTesting,
  onTest,
  onEdit,
  onDelete,
}: ConnectionActionsProps) =>
  can.test || can.edit || can.delete ? (
    <RowActions>
      {can.test && (
        <RowAction
          icon={isTesting ? Spinner : TestTube2}
          label={`Test ${connection.name}`}
          disabled={isTesting}
          onClick={() => onTest(connection.id)}
        />
      )}
      {can.edit && (
        <RowAction
          icon={Settings2}
          label={`Edit ${connection.name}`}
          onClick={() => onEdit(connection)}
        />
      )}
      {can.delete && (
        <RowAction
          icon={Trash2}
          label={`Delete ${connection.name}`}
          tone="destructive"
          onClick={() => onDelete(connection)}
        />
      )}
    </RowActions>
  ) : null;
