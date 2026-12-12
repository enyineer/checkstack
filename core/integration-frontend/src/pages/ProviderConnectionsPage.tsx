/**
 * Provider Connections Page
 *
 * Manages site-wide connections for a specific integration provider.
 * Uses the provider's connectionSchema with DynamicForm for the configuration UI.
 */
import { useState } from "react";
import { useParams } from "react-router";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DynamicIcon,
  EmptyState,
  ListEmptyState,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  DynamicForm,
  Input,
  Label,
  useToast,
  useConfirm,
  toastError,
  Spinner,
  deriveServerFieldErrors,
  parseServerValidationData,
  omitKeepExistingSecrets,
  listSecretFieldKeys,
  type FieldErrorMap,
  type LucideIconName,
  formatDate,
} from "@checkstack/ui";
import { simpleTestEnvelope } from "@checkstack/common";
import {
  mergeReads,
  readyData,
  usePluginClient,
  useBreadcrumbLabel,
} from "@checkstack/frontend-api";
import {
  IntegrationApi,
  type ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import { presentConnectionStatus } from "../components/connectionStatus.logic";

export const ProviderConnectionsPage = () => {
  const { providerId } = useParams<{ providerId: string }>();

  const client = usePluginClient(IntegrationApi);
  const toast = useToast();

  // Dialog states
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const confirm = useConfirm();
  const [selectedConnection, setSelectedConnection] = useState<
    ProviderConnectionRedacted | undefined
  >();

  // Form state
  const [formName, setFormName] = useState("");
  const [formConfig, setFormConfig] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  // Test state
  const [testingId, setTestingId] = useState<string | undefined>();
  const [testResults, setTestResults] = useState<
    Record<string, { success: boolean; message?: string }>
  >({});

  // Form validation state
  const [configValid, setConfigValid] = useState(false);
  // Server validation errors mapped to form fields (cleared on each submit).
  const [serverFieldErrors, setServerFieldErrors] = useState<FieldErrorMap>({});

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

  // Try to surface a mutation error INLINE on the offending form fields. The
  // backend attaches structured zod issues (field path + message) to the
  // error `data` for connection-config validation failures; parse that
  // payload (typed, via the shared schema) and map each issue to its field.
  // Anything not field-mappable (generic / unknown errors, or issues whose
  // root is not a rendered field) falls back to the existing toast so nothing
  // is swallowed.
  const handleMutationError = (action: string, error: unknown): void => {
    const schema = provider?.connectionSchema;
    const data =
      error && typeof error === "object" && "data" in error
        ? error.data
        : undefined;
    const parsed = schema ? parseServerValidationData(data) : undefined;

    if (schema && parsed) {
      const { mapped, unmapped } = deriveServerFieldErrors({
        issues: parsed.issues,
        schema,
      });
      if (Object.keys(mapped).length > 0) {
        setServerFieldErrors(mapped);
      }
      // Surface any non-mappable issues (and a fully-unmappable payload) via
      // the toast so they are never silently dropped.
      if (unmapped.length > 0 || Object.keys(mapped).length === 0) {
        toastError(toast, action, error);
      }
      return;
    }

    toastError(toast, action, error);
  };

  // Mutations
  // Gate-fused mutations: each verdict comes from the procedure's own contract,
  // so a viewer (read) sees the list without any edit control.
  const createMutation = client.createConnection.useGatedMutation({
    toast: { ok: "Connection created successfully" },
    onSuccess: () => {
      setCreateDialogOpen(false);
      setFormName("");
      setFormConfig({});
      setSaving(false);
    },
    onError: (error) => {
      handleMutationError("Failed to create connection", error);
      setSaving(false);
    },
  });

  const updateMutation = client.updateConnection.useGatedMutation({
    toast: { ok: "Connection updated successfully" },
    onSuccess: () => {
      setEditDialogOpen(false);
      setSelectedConnection(undefined);
      setSaving(false);
    },
    onError: (error) => {
      handleMutationError("Failed to update connection", error);
      setSaving(false);
    },
  });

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

  // In EDIT mode every `x-secret` field defined by the provider schema may
  // already hold a stored value (secrets are redacted out of the loaded
  // preview), so a blank input means "keep existing" and is valid. In CREATE
  // mode no secret is stored yet, so this is empty and blank secrets stay
  // required.
  const keepExistingSecretFields = provider?.connectionSchema
    ? listSecretFieldKeys(provider.connectionSchema)
    : [];

  const handleCreate = () => {
    if (!providerId || !formName.trim()) return;
    setServerFieldErrors({});
    setSaving(true);
    createMutation.mutate({
      providerId,
      name: formName.trim(),
      config: formConfig,
    });
  };

  // Reset form when creating
  const openCreateDialog = () => {
    setFormName("");
    setFormConfig({});
    setConfigValid(false);
    setServerFieldErrors({});
    setCreateDialogOpen(true);
  };

  const handleUpdate = () => {
    if (!selectedConnection || !provider?.connectionSchema) return;
    setServerFieldErrors({});
    setSaving(true);
    // Drop blank keep-existing secrets so an empty input does not clear the
    // stored secret on update.
    const config = omitKeepExistingSecrets({
      schema: provider.connectionSchema,
      value: formConfig,
      keepExistingSecretFields,
    });
    updateMutation.mutate({
      id: selectedConnection.id,
      updates: {
        name: formName.trim() || selectedConnection.name,
        config,
      },
    });
  };


  const handleTest = (connectionId: string) => {
    setTestingId(connectionId);
    testMutation.mutate({ id: connectionId });
  };

  const openEditDialog = (connection: ProviderConnectionRedacted) => {
    setSelectedConnection(connection);
    setFormName(connection.name);
    setFormConfig(connection.configPreview);
    setConfigValid(true); // Existing connections should have valid config
    setServerFieldErrors({});
    setEditDialogOpen(true);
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
    edit: updateMutation.allowed,
    delete: deleteMutation.allowed,
  };
  const canCreate = createMutation.allowed;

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
          onEdit={openEditDialog}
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
          <Button onClick={openCreateDialog}>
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
              <Button onClick={openCreateDialog}>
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
                    onEdit={openEditDialog}
                    onDelete={(connection) => void openDeleteConfirm(connection)}
                  />
                </div>
              </div>
            );
          }}
        />
      )}

      </SettingsSection>

      {/* Create dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New connection</DialogTitle>
            <DialogDescription>
              Create a new {provider?.displayName} connection
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="connection-name">Connection name</Label>
              <Input
                id="connection-name"
                placeholder="e.g., Production Server"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>
            {provider?.connectionSchema && (
              <DynamicForm
                schema={provider.connectionSchema}
                value={formConfig}
                onChange={setFormConfig}
                onValidChange={setConfigValid}
                showInlineErrors
                fieldErrors={serverFieldErrors}
              />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setCreateDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!formName.trim() || !configValid || saving}
            >
              {saving && <Spinner size="sm" className="mr-2" />}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit connection</DialogTitle>
            <DialogDescription>Update connection settings</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="edit-connection-name">Connection name</Label>
              <Input
                id="edit-connection-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>
            {provider?.connectionSchema && (
              <DynamicForm
                schema={provider.connectionSchema}
                value={formConfig}
                onChange={setFormConfig}
                onValidChange={setConfigValid}
                showInlineErrors
                fieldErrors={serverFieldErrors}
                keepExistingSecretFields={keepExistingSecretFields}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdate} disabled={!configValid || saving}>
              {saving && <Spinner size="sm" className="mr-2" />}
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
