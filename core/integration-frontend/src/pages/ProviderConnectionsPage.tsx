/**
 * Provider Connections Page
 *
 * Manages site-wide connections for a specific integration provider.
 * Uses the provider's connectionSchema with DynamicForm for the configuration UI.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Plug, Plus, Settings2 } from "lucide-react";
import {
  NotFound,
  QueryErrorState,
  SettingsPageLayout,
  StatusBadge,
  ResultVerdictLine,
  Button,
  DynamicIcon,
  EmptyState,
  DataTable,
  type ListColumns,
  type RowActionSet,
  timeColumn,
  useToast,
  useConfirm,
  Spinner,
} from "@checkstack/ui";
import {
  resolveRoute,
  simpleTestEnvelope,
  type ConnectionTestResult,
  type LucideIconName,
  doneText,
} from "@checkstack/common";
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
    Record<string, ConnectionTestResult>
  >({});

  // Queries using hooks
  const providersRead = client.listProviders.useGatedQuery({});
  const providers = readyData(providersRead) ?? [];
  const provider = providers.find((p) => p.qualifiedId === providerId);
  // Only for a provider that exists: the server refuses the read for an
  // unknown one, and the page would wait for its retries.
  const connectionsRead = client.listConnections.useGatedQuery(
    { providerId: providerId ?? "" },
    { enabled: provider !== undefined },
  );
  // The page renders from both reads: a failed or denied read shows an error
  // or access state below, never "Provider not found" / "No connections".
  const pageRead = mergeReads<unknown, null>({
    reads: [providersRead, connectionsRead],
    combine: () => null,
  });
  const connections = readyData(connectionsRead) ?? [];

  const loading = pageRead.state === "loading";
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
    toast: { ok: doneText({ thing: "Connection", done: "deleted" }), fail: "Could not delete the connection" },
  });

  const testMutation = client.testConnection.useGatedMutation({
    toast: { fail: "Could not test the connection" },
    onSuccess: (result, variables) => {
      setTestResults((prev) => ({
        ...prev,
        [variables.id]: result,
      }));
      if (result.ok) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
      setTestingId(undefined);
    },
    onError: (_error, variables) => {
      setTestResults((prev) => ({
        ...prev,
        [variables.id]: { ok: false, message: "Test failed" },
      }));
      setTestingId(undefined);
    },
  });

  const handleTest = (connectionId: string) => {
    setTestingId(connectionId);
    testMutation.mutate({ id: connectionId });
  };

  const openDeleteConfirm = async (connection: ProviderConnectionRedacted) => {
    const confirmed = await confirm.confirmDelete({
      type: "connection",
      name: connection.name,
      loses: "Its address and credentials are deleted. Whatever still uses it stops working.",
    });
    if (confirmed) deleteMutation.mutate({ id: connection.id });
  };

  const connectionActionGates: ConnectionActionGates = {
    test: testMutation.allowed,
    edit: updateAccess.allowed,
    delete: deleteMutation.allowed,
  };
  const canCreate = createAccess.allowed && provider !== undefined;

  const columns: ListColumns<ProviderConnectionRedacted> = {
    status: {
      cell: (conn) => <ConnectionStatus testResult={testResults[conn.id]} />,
      width: "9rem",
    },
    name: {
      text: (conn) => conn.name,
      badge: () => (
        <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border bg-surface-inset text-muted-foreground">
          <DynamicIcon name={providerIcon} className="h-3.5 w-3.5" />
        </span>
      ),
    },
    facts: [
      timeColumn<ProviderConnectionRedacted>({
        id: "created",
        header: "Created",
        mode: "date",
        value: (conn) => conn.createdAt,
      }),
    ],
    actions: (conn) =>
      connectionActions({
        connection: conn,
        isTesting: testingId === conn.id,
        can: connectionActionGates,
        onTest: handleTest,
        onEdit: openEdit,
        onDelete: (connection) => void openDeleteConfirm(connection),
      }),
  };

  const notFound = (
    <NotFound
      subject="provider"
      backTo={{ label: "integrations", to: resolveRoute(integrationRoutes.routes.list) }}
    />
  );
  if (!providerId || (providersRead.state === "ready" && !provider)) {
    return notFound;
  }

  if (pageRead.state === "denied") {
    return (
      <SettingsPageLayout width="table" title="Connections" allowed={false} loading={false}>
        {null}
      </SettingsPageLayout>
    );
  }
  if (pageRead.state === "error") {
    return (
      <SettingsPageLayout width="table" title="Connections">
        <QueryErrorState
          error={pageRead.error}
          resource="connections"
          onRetry={() => void pageRead.refetch()}
        />
      </SettingsPageLayout>
    );
  }

  if (!loading && !provider?.connectionSchema) {
    return (
      <SettingsPageLayout width="table" title={provider?.displayName ?? "Provider"}>
        <EmptyState
          icon={<Settings2 className="h-12 w-12" />}
          title="No connection management"
          description="This provider does not support site-wide connections."
        />
      </SettingsPageLayout>
    );
  }

  return (
    <SettingsPageLayout
      width="table"
      title={`${provider?.displayName ?? "Provider"} connections`}
      description="Each connection holds the credentials and base configuration this provider needs. Automations and subscriptions pick one by name."
      loading={loading}
      createAction={
        canCreate ? (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4 mr-2" />
            New connection
          </Button>
        ) : undefined
      }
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
          ownsCreateAction
        />
      ) : (
        <DataTable
          noun={{ singular: "connection", plural: "connections" }}
          data={connections}
          columns={columns}
          getRowId={(conn) => conn.id}
          // No second panel surface inside the page.
          surface={false}
        />
      )}
    </SettingsPageLayout>
  );
};

interface ConnectionStatusProps {
  testResult: ConnectionTestResult | undefined;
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
  if (!testResult || testResult.ok || !testResult.message) {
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

/** What the caller may do with one connection, each action on its own gate. */
const connectionActions = ({
  connection,
  can,
  isTesting,
  onTest,
  onEdit,
  onDelete,
}: ConnectionActionsProps): RowActionSet | undefined => {
  const test = {
    label: "Test",
    icon: isTesting ? Spinner : Plug,
    disabledReason: isTesting ? "Testing the connection" : undefined,
    onClick: () => onTest(connection.id),
  };
  const edit = { kind: "edit", onClick: () => onEdit(connection) } as const;
  const remove = { kind: "delete", onClick: () => onDelete(connection) } as const;
  if (can.edit) {
    return {
      primary: edit,
      more: [...(can.test ? [test] : []), ...(can.delete ? [remove] : [])],
    };
  }
  if (can.test) return { primary: test, more: can.delete ? [remove] : [] };
  if (can.delete) return { primary: remove };
  return undefined;
};
