import { type ReactNode } from "react";
import { useNavigate } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  GitOpsApi,
  gitopsContract,
  gitopsRoutes,
  pluginMetadata as gitopsPluginMetadata,
  providerDisplayName,
} from "@checkstack/gitops-common";
import { Tip } from "@checkstack/tips-frontend";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  DataTable,
  type DataTableColumn,
  EmptyState,
  formatDateTime,
  formatSecondsShort,
  QueryErrorState,
  RowAction,
  RowActions,
  StatusBadge,
  useConfirm,
  Spinner,
} from "@checkstack/ui";
import { GitBranch, Plus, RefreshCw, Trash, Pencil } from "lucide-react";
import { ProviderTypeIcon } from "./ProviderTypeIcon";
import { deletionPolicyLabel } from "./gitopsDisplay.logic";
import { classifySyncHealth } from "./providerSyncHealth.logic";



/** The provider's name, with where it syncs from as the secondary line. */
const ProviderName = ({
  provider,
}: {
  provider: { config: Record<string, unknown>; target: string };
}) => {
  const { name, secondary } = providerDisplayName(provider);
  return (
    <div className="min-w-0">
      <div className="font-semibold text-foreground truncate">{name}</div>
      {secondary !== undefined && (
        <div className="text-xs text-muted-foreground truncate">{secondary}</div>
      )}
    </div>
  );
};

const formatLastSync = (date: Date | null) => {
  if (!date) return "Never";
  return formatDateTime(date);
};

export const ProviderList = () => {
  const client = usePluginClient(GitOpsApi);
  const accessApi = useApi(accessApiRef);

  const { allowed: canManage } = accessApi.useProcedureAccess(
    gitopsContract.createProvider,
  );

  // The editor is a page of its own (Settings > GitOps > New provider /
  // the provider), not a dialog.
  const navigate = useNavigate();
  const openCreate = () => void navigate(resolveRoute(gitopsRoutes.routes.providerCreate));
  const openEdit = (providerId: string) =>
    void navigate(resolveRoute(gitopsRoutes.routes.providerEdit, { providerId }));
  const confirm = useConfirm();

  const providersRead = client.listProviders.useGatedQuery({});
  // Ready data only: the error / denied states render before the empty state.
  const providers = readyData(providersRead);

  const deleteMutation = client.deleteProvider.useMutation({
    toast: { ok: "Provider deleted successfully", fail: "Failed to delete provider" },
  });
  const requestDelete = async (provider: { id: string; name: string }) => {
    const confirmed = await confirm({
      title: "Delete provider",
      description: `Are you sure you want to delete the provider for "${provider.name}"? All provenance tracking will be removed.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id: provider.id });
  };

  // Gate-fused: "sync now" is the operate level, so a responder can sync a
  // provider they cannot edit.
  const syncMutation = client.triggerSync.useGatedMutation({
    toast: { ok: "Sync triggered successfully", fail: "Failed to trigger sync" },
  });

  const providerRows = (providers ?? []).map((provider) => ({
    provider,
    health: classifySyncHealth({
      lastSyncAt: provider.lastSyncAt,
      lastSyncError: provider.lastSyncError,
    }),
  }));

  type ProviderRow = (typeof providerRows)[number];

  const canSync = syncMutation.allowed;

  // Sync (operate) and edit/delete (manage) cluster, each action on its own
  // gate, shared by the desktop row and the mobile card so the two stay in
  // lock-step.
  const renderActions = ({ provider }: ProviderRow): ReactNode =>
    canSync || canManage ? (
      <RowActions>
        {canSync && (
          <RowAction
            icon={RefreshCw}
            label="Trigger sync"
            onClick={() => syncMutation.mutate({ providerId: provider.id })}
          />
        )}
        {canManage && (
          <RowAction
            icon={Pencil}
            label="Edit provider"
            onClick={() => openEdit(provider.id)}
          />
        )}
        {canManage && (
          <RowAction
            icon={Trash}
            label="Delete provider"
            tone="destructive"
            onClick={() =>
              void requestDelete({
                id: provider.id,
                name: providerDisplayName(provider).name,
              })
            }
          />
        )}
      </RowActions>
    ) : null;

  // Sync-health badge, shared by the desktop cell and the mobile card.
  const renderSyncHealth = ({ health }: ProviderRow): ReactNode => (
    <StatusBadge status={health.status} label={health.label} />
  );

  const columns: DataTableColumn<ProviderRow>[] = [
    {
      id: "provider",
      header: "Provider",
      sortValue: ({ provider }) => providerDisplayName(provider).name,
      searchValue: ({ provider }) =>
        `${providerDisplayName(provider).name} ${provider.target}`,
      cell: ({ provider }) => (
        <div className="flex min-w-0 items-center gap-2">
          <ProviderTypeIcon icon={provider.typeIcon} />
          <ProviderName provider={provider} />
        </div>
      ),
    },
    {
      id: "path",
      header: "Path pattern",
      searchValue: ({ provider }) => provider.pathPattern,
      cell: ({ provider }) => (
        <span className="text-muted-foreground truncate">
          {provider.pathPattern}
        </span>
      ),
    },
    {
      id: "interval",
      header: "Interval",
      cell: ({ provider }) => (
        <span className="tabular-nums text-muted-foreground">
          every {formatSecondsShort({ seconds: provider.syncInterval })}
        </span>
      ),
    },
    {
      id: "deletionPolicy",
      header: "Deletion policy",
      cell: ({ provider }) => (
        <Badge
          variant={
            provider.deletionPolicy === "auto" ? "destructive" : "outline"
          }
        >
          {deletionPolicyLabel({ policy: provider.deletionPolicy })}
        </Badge>
      ),
    },
    {
      id: "syncHealth",
      header: "Sync health",
      sortValue: ({ health }) => health.label,
      cell: (row) => renderSyncHealth(row),
    },
    {
      id: "lastSync",
      header: "Last sync",
      sortValue: ({ provider }) =>
        provider.lastSyncAt ? new Date(provider.lastSyncAt).getTime() : null,
      cell: ({ provider }) => (
        <div className="text-xs text-muted-foreground">
          <div className="tabular-nums whitespace-nowrap">
            {formatLastSync(provider.lastSyncAt)}
          </div>
          {provider.lastSyncError && (
            <div className="text-status-down-text truncate max-w-48">
              {provider.lastSyncError}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      width: "1px",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (row) => renderActions(row),
    },
  ];

  return (
      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>Git providers</CardTitle>
            {canManage && providers !== undefined && providers.length > 0 && (
              <Tip
                plugin={gitopsPluginMetadata}
                id="providers.create"
                gate={{ procedure: gitopsContract.createProvider }}
                title="Manage Checkstack from Git"
                description="Connect a GitHub or GitLab repository and Checkstack keeps your systems, groups and health checks in sync with the files in it. Changes are reviewed as pull requests, and the history lives in Git."
                side="bottom"
                align="end"
              >
                <Button size="sm" onClick={openCreate}>
                  <Plus className="w-4 h-4 mr-2" />
                  Add provider
                </Button>
              </Tip>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          {providersRead.state === "error" ? (
            <QueryErrorState
              error={providersRead.error}
              resource="providers"
              onRetry={() => void providersRead.refetch()}
            />
          ) : providersRead.state === "denied" ? null : providers === undefined ? (
            <div className="flex justify-center py-8">
              <Spinner label="Loading..." />
            </div>
          ) : providers.length === 0 ? (
            <EmptyState
              embedded
              icon={<GitBranch className="size-10" />}
              title="Manage Checkstack from a Git repository"
              description="Keep your systems, groups and health checks in files in Git. Checkstack applies every change you push, and you review changes like any other code."
              steps={[
                "Connect GitHub or GitLab with a read-only token.",
                "Pick the folder that holds your Checkstack files.",
                "Push a change. Checkstack applies it and shows where each item came from.",
              ]}
              actions={
                canManage ? (
                  <Button onClick={openCreate}>
                    <Plus className="w-4 h-4 mr-2" />
                    Connect a Git repository
                  </Button>
                ) : undefined
              }
              ownsCreateAction
            />
          ) : (
            <DataTable
              noun={{ singular: "GitOps source", plural: "GitOps sources" }}
              data={providerRows}
              columns={columns}
              getRowId={({ provider }) => provider.id}
              searchPlaceholder="Search providers..."
              defaultSort={{ columnId: "provider", direction: "asc" }}
              renderMobileCard={(row) => {
                const { provider } = row;
                return (
                  <Card className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderTypeIcon icon={provider.typeIcon} />
                        <ProviderName provider={provider} />
                      </div>
                      {renderSyncHealth(row)}
                    </div>
                    <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
                      <div className="truncate">{provider.pathPattern}</div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">
                          every {formatSecondsShort({ seconds: provider.syncInterval })}
                        </span>
                        <span>·</span>
                        <Badge
                          variant={
                            provider.deletionPolicy === "auto"
                              ? "destructive"
                              : "outline"
                          }
                        >
                          {deletionPolicyLabel({ policy: provider.deletionPolicy })}
                        </Badge>
                      </div>
                      <div className="tabular-nums">
                        Last sync: {formatLastSync(provider.lastSyncAt)}
                      </div>
                      {provider.lastSyncError && (
                        <div className="text-status-down-text truncate">
                          {provider.lastSyncError}
                        </div>
                      )}
                    </div>
                    {(canSync || canManage) && (
                      <div className="mt-2 flex justify-end">
                        {renderActions(row)}
                      </div>
                    )}
                  </Card>
                );
              }}
            />
          )}
        </CardContent>
      </Card>
  );
};
