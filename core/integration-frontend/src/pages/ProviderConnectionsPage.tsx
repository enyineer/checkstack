/**
 * Provider Connections Page
 *
 * Manages site-wide connections for a specific integration provider.
 * Uses the provider's connectionSchema with DynamicForm for the configuration UI.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Plus, Settings2 } from "lucide-react";
import {
  NotFound,
  QueryErrorState,
  SettingsPageLayout,
  Button,
  DynamicIcon,
  EmptyState,
  useToast,
  useConfirm,
} from "@checkstack/ui";
import {
  resolveRoute,
  type ConnectionTestResult,
  type LucideIconName,
  doneText,
  userFacingErrorText,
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
  type ConnectionUsage,
  type ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import {
  ConnectionsTable,
  type ConnectionActionGates,
} from "../components/ConnectionsTable";
import { connectionDeleteFacts } from "../components/connectionUsage.logic";
import { ConnectionUses } from "../components/ConnectionUses";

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

  // The connection whose uses are being looked up, before the delete question.
  const [checkingUsageId, setCheckingUsageId] = useState<string | undefined>();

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
    // A failure stays in the question, see `run` below.
    toast: { ok: doneText({ thing: "Connection", done: "deleted" }) },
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
    onError: (error, variables) => {
      setTestResults((prev) => ({
        ...prev,
        [variables.id]: { ok: false, message: userFacingErrorText({ error }) },
      }));
      setTestingId(undefined);
    },
  });

  const handleTest = (connectionId: string) => {
    setTestingId(connectionId);
    testMutation.mutate({ id: connectionId });
  };

  const openDeleteConfirm = async (connection: ProviderConnectionRedacted) => {
    // Ask first what needs it, so the question can name it. An unreadable
    // answer is said as such, never as "nothing uses it".
    setCheckingUsageId(connection.id);
    let usage: ConnectionUsage | undefined;
    try {
      usage = await client.getConnectionUsage.call({ id: connection.id });
    } catch {
      usage = undefined;
    }
    setCheckingUsageId(undefined);
    const { loses, shown, more } = connectionDeleteFacts({ usage });
    await confirm.confirmDelete({
      type: "connection",
      name: connection.name,
      loses,
      ...(shown.length > 0 || more ? { details: <ConnectionUses shown={shown} more={more} /> } : {}),
      run: () => deleteMutation.mutateAsync({ id: connection.id }),
    });
  };

  const connectionActionGates: ConnectionActionGates = {
    test: testMutation.allowed,
    edit: updateAccess.allowed,
    delete: deleteMutation.allowed,
  };
  const canCreate = createAccess.allowed && provider !== undefined;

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
      description={`Each connection holds an address and a way to sign in. ${provider?.usedBy ?? "Automations"} can use it by its name.`}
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
          title="No connections yet"
          description={`A connection lets Checkstack sign in to ${provider?.displayName ?? "this provider"}. ${provider?.usedBy ?? "Automations"} can use it as soon as it exists.`}
          steps={
            canCreate
              ? [
                  `Choose New connection and enter how to sign in to ${provider?.displayName ?? "this provider"}.`,
                  "Give it a name that says where it points, for example Production or Sandbox.",
                  "Test it, then pick it where you need it.",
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
        <ConnectionsTable
          connections={connections}
          icon={providerIcon}
          testResults={testResults}
          can={connectionActionGates}
          testingId={testingId}
          checkingUsageId={checkingUsageId}
          onTest={handleTest}
          onEdit={openEdit}
          onDelete={(connection) => void openDeleteConfirm(connection)}
        />
      )}
    </SettingsPageLayout>
  );
};
